const { randomUUID } = require("crypto");
const { getAuth } = require("firebase-admin/auth");
const WebSocket = require("ws");
const firebaseApp = require("../config/firebaseAdmin");

const MAX_PARTICIPANTS = Math.max(2, Math.min(16, Number(process.env.CALL_MAX_PARTICIPANTS) || 8));
const MAX_CHAT_LENGTH = 2000;
const MAX_FILE_BYTES = 32 * 1024;
const rooms = new Map();

const send = (socket, message) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
};

const validRoomId = (roomId) => typeof roomId === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(roomId);

function attachCallSignaling(server, allowedOrigin) {
    const allowedOrigins = new Set(Array.isArray(allowedOrigin) ? allowedOrigin : [allowedOrigin]);
    const webSocketServer = new WebSocket.WebSocketServer({
        noServer: true,
        maxPayload: 65536
    });
    const heartbeat = setInterval(() => {
        for (const socket of webSocketServer.clients) {
            if (socket.readyState !== WebSocket.OPEN || socket.isAlive === false) {
                socket.terminate();
            } else {
                socket.isAlive = false;
                socket.ping();
            }
        }
    }, 30000);
    heartbeat.unref();

    server.on("upgrade", (request, socket, head) => {
        let requestPath;
        try {
            requestPath = new URL(request.url, "http://localhost").pathname;
        } catch (error) {
            socket.destroy();
            return;
        }

        if (requestPath !== "/ws/calls" || !allowedOrigins.has(request.headers.origin)) {
            socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
            socket.destroy();
            return;
        }

        webSocketServer.handleUpgrade(request, socket, head, (webSocket) => {
            webSocketServer.emit("connection", webSocket, request);
        });
    });

    webSocketServer.on("connection", (socket) => {
        let participant = null;
        let authenticating = false;
        socket.isAlive = true;
        socket.on("pong", () => { socket.isAlive = true; });
        const authTimeout = setTimeout(() => {
            send(socket, { type: "error", message: "Authenticate to join this meeting." });
            socket.close(4401, "Authentication timeout");
        }, 5000);

        socket.on("message", async (rawMessage) => {
            let message;
            try {
                message = JSON.parse(rawMessage.toString());
            } catch (error) {
                send(socket, { type: "error", message: "Invalid message format." });
                return;
            }

            if (!participant) {
                if (authenticating) return;
                if (message.type !== "authenticate" || !validRoomId(message.roomId) || typeof message.token !== "string") {
                    send(socket, { type: "error", message: "A valid meeting ID and sign-in token are required." });
                    socket.close(4401, "Authentication required");
                    return;
                }

                authenticating = true;
                try {
                    const identity = await getAuth(firebaseApp).verifyIdToken(message.token);
                    let room = rooms.get(message.roomId);
                    if (!room) {
                        room = {
                            participants: new Map(),
                            hostId: null,
                            hostUid: null,
                            createdAt: Date.now(),
                            locked: false,
                            permissions: { chat: true, screenShare: true }
                        };
                        rooms.set(message.roomId, room);
                    }
                    const reconnectingParticipant = Array.from(room.participants.values()).find((item) => item.uid === identity.uid);
                    if (room.locked && !reconnectingParticipant && identity.uid !== room.hostUid) {
                        send(socket, { type: "error", message: "This meeting is locked." });
                        socket.close(4403, "Meeting locked");
                        return;
                    }
                    if (room.participants.size >= MAX_PARTICIPANTS && !reconnectingParticipant) {
                        send(socket, { type: "error", message: `This meeting is full (maximum ${MAX_PARTICIPANTS} participants).` });
                        socket.close(4403, "Meeting full");
                        return;
                    }

                    clearTimeout(authTimeout);
                    if (reconnectingParticipant) {
                        room.participants.delete(reconnectingParticipant.id);
                        reconnectingParticipant.socket.close(4001, "Participant reconnected");
                    }
                    participant = {
                        id: randomUUID(),
                        uid: identity.uid,
                        name: String(message.displayName || identity.name || identity.email?.split("@")[0] || "Participant").trim().slice(0, 60),
                        messageTimes: [],
                        isHost: Boolean(reconnectingParticipant?.isHost) || room.participants.size === 0 || identity.uid === room.hostUid,
                        socket
                    };
                    if (participant.isHost) {
                        room.hostId = participant.id;
                        room.hostUid = identity.uid;
                    }
                    room.participants.set(participant.id, participant);
                    socket.roomId = message.roomId;
                    socket.participantId = participant.id;

                    send(socket, {
                        type: "joined",
                        participant: { id: participant.id, name: participant.name, isHost: participant.isHost },
                        participants: Array.from(room.participants.values(), ({ id, name, isHost }) => ({ id, name, isHost })),
                        permissions: room.permissions,
                        locked: room.locked,
                        startedAt: room.createdAt
                    });
                    for (const other of room.participants.values()) {
                        if (other.id !== participant.id) {
                            send(other.socket, { type: "participant-joined", participant: { id: participant.id, name: participant.name, isHost: participant.isHost } });
                        }
                    }
                } catch (error) {
                    console.error("Unable to authenticate call participant:", error.message);
                    send(socket, { type: "error", message: "Meeting sign-in failed. Please sign in again." });
                    socket.close(4401, "Invalid authentication");
                } finally {
                    authenticating = false;
                }
                return;
            }

            const room = rooms.get(socket.roomId);
            if (!room || !room.participants.has(participant.id)) return;
            const isHost = participant.isHost;

            if (message.type === "signal") {
                const target = room.participants.get(message.to);
                if (target && message.signal && ["offer", "answer", "candidate"].includes(message.signal.type)) {
                    send(target.socket, { type: "signal", from: participant.id, signal: message.signal });
                }
            } else if (message.type === "status") {
                const status = {
                    muted: Boolean(message.status?.muted),
                    cameraOff: Boolean(message.status?.cameraOff),
                    speaking: Boolean(message.status?.speaking),
                    connection: ["good", "poor", "reconnecting"].includes(message.status?.connection) ? message.status.connection : "good",
                    raisedHand: Boolean(message.status?.raisedHand),
                    sharingScreen: Boolean(message.status?.sharingScreen)
                };
                for (const other of room.participants.values()) {
                    if (other.id !== participant.id) send(other.socket, { type: "participant-status", participantId: participant.id, status });
                }
            } else if (message.type === "chat" || message.type === "file") {
                if (!room.permissions.chat) {
                    send(socket, { type: "error", message: "Chat is disabled by the host." });
                    return;
                }
                const now = Date.now();
                participant.messageTimes = participant.messageTimes.filter((timestamp) => now - timestamp < 60000);
                if (participant.messageTimes.length >= 30) {
                    send(socket, { type: "error", message: "Please wait before sending more chat messages." });
                    return;
                }
                participant.messageTimes.push(now);
                const text = typeof message.text === "string" ? message.text.trim() : "";
                const dataUrl = typeof message.dataUrl === "string" ? message.dataUrl : "";
                if (message.type === "chat" && (!text || text.length > MAX_CHAT_LENGTH)) return;
                if (message.type === "file" && (
                    !text ||
                    text.length > 120 ||
                    dataUrl.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 100 ||
                    !/^data:(image\/(png|jpeg|gif|webp)|text\/plain|application\/pdf);base64,[A-Za-z0-9+/]+=*$/.test(dataUrl)
                )) {
                    send(socket, { type: "error", message: "Files must be named and no larger than 32 KB." });
                    return;
                }
                const event = {
                    type: "chat-message",
                    message: {
                        id: randomUUID(),
                        senderId: participant.id,
                        senderName: participant.name,
                        kind: message.type,
                        text,
                        ...(message.type === "file" ? { dataUrl, mimeType: String(message.mimeType || "application/octet-stream").slice(0, 100) } : {}),
                        sentAt: Date.now()
                    }
                };
                for (const other of room.participants.values()) send(other.socket, event);
            } else if (message.type === "moderate" && isHost) {
                const target = room.participants.get(message.targetId);
                if (message.action === "lock") {
                    room.locked = Boolean(message.value);
                    for (const other of room.participants.values()) send(other.socket, { type: "meeting-lock", locked: room.locked });
                } else if (message.action === "permissions") {
                    room.permissions = {
                        chat: Boolean(message.permissions?.chat),
                        screenShare: Boolean(message.permissions?.screenShare)
                    };
                    for (const other of room.participants.values()) send(other.socket, { type: "permissions", permissions: room.permissions });
                } else if (target && message.action === "remove" && target.id !== participant.id) {
                    send(target.socket, { type: "removed", message: "The host removed you from the meeting." });
                    target.socket.close(4403, "Removed by host");
                } else if (target && message.action === "mute" && target.id !== participant.id) {
                    send(target.socket, { type: "force-mute" });
                } else if (target && message.action === "cohost") {
                    target.isHost = Boolean(message.value);
                    send(target.socket, { type: "host-status", isHost: target.isHost });
                    for (const other of room.participants.values()) {
                        send(other.socket, { type: "participant-role", participantId: target.id, isHost: target.isHost });
                    }
                } else if (message.action === "end") {
                    for (const other of room.participants.values()) {
                        send(other.socket, { type: "meeting-ended" });
                        other.socket.close(1000, "Meeting ended by host");
                    }
                    rooms.delete(socket.roomId);
                }
            }
        });

        socket.on("close", () => {
            clearTimeout(authTimeout);
            if (!participant) return;
            const room = rooms.get(socket.roomId);
            if (!room) return;
            room.participants.delete(participant.id);
            for (const other of room.participants.values()) {
                send(other.socket, { type: "participant-left", participantId: participant.id });
            }
            if (!room.participants.size) {
                rooms.delete(socket.roomId);
                return;
            }
            if (room.hostId === participant.id) {
                const nextHost = room.participants.values().next().value;
                room.hostId = nextHost.id;
                room.hostUid = nextHost.uid;
                nextHost.isHost = true;
                send(nextHost.socket, { type: "host-status", isHost: true });
                for (const other of room.participants.values()) {
                    send(other.socket, { type: "participant-role", participantId: nextHost.id, isHost: true });
                }
            }
        });
    });

    return webSocketServer;
}

module.exports = attachCallSignaling;
