import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { API_ORIGIN } from "../services/apiOrigin";
import "./Call.css";

const FILE_LIMIT = 32 * 1024;
const AUDIO_CONSTRAINTS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
const getVideoConstraints = (quality = "auto", deviceId, facingMode) => {
  const dimensions = quality === "360p"
    ? { width: { ideal: 640 }, height: { ideal: 360 } }
    : { width: { ideal: 1280 }, height: { ideal: 720 } };
  return {
    ...dimensions,
    frameRate: { ideal: 24, max: 30 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
    ...(!deviceId && facingMode ? { facingMode: { ideal: facingMode } } : {})
  };
};
const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" }
];
const getIceServers = () => {
  const configured = import.meta.env.VITE_RTC_ICE_SERVERS;
  if (!configured) return DEFAULT_ICE_SERVERS;
  try {
    const servers = JSON.parse(configured);
    if (!Array.isArray(servers) || servers.some((server) => !server?.urls)) {
      throw new Error("Expected an array of ICE server objects with urls.");
    }
    return [...servers, ...DEFAULT_ICE_SERVERS];
  } catch (configError) {
    console.error("Invalid VITE_RTC_ICE_SERVERS configuration:", configError);
    return DEFAULT_ICE_SERVERS;
  }
};
const ICE_SERVERS = getIceServers();
const getVideoSender = (connection) => connection.getSenders().find((sender) => sender.track?.kind === "video")
  || connection.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === "video")?.sender;
const getAudioSender = (connection) => connection.getSenders().find((sender) => sender.track?.kind === "audio")
  || connection.getTransceivers().find((transceiver) => transceiver.receiver.track.kind === "audio")?.sender;

function Call() {
  const { roomId: routeRoomId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [roomId, setRoomId] = useState(routeRoomId || "");
  const [joined, setJoined] = useState(false);
  const [participantId, setParticipantId] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [sharingScreen, setSharingScreen] = useState(false);
  const [raisedHand, setRaisedHand] = useState(false);
  const [isHost, setIsHost] = useState(false);
  const [meetingLocked, setMeetingLocked] = useState(false);
  const [permissions, setPermissions] = useState({ chat: true, screenShare: true });
  const [devices, setDevices] = useState([]);
  const [audioDevices, setAudioDevices] = useState([]);
  const [selectedAudioDevice, setSelectedAudioDevice] = useState("");
  const [messageText, setMessageText] = useState("");
  const [messages, setMessages] = useState([]);
  const [activePanel, setActivePanel] = useState("people");
  const [error, setError] = useState("");
  const [connectionState, setConnectionState] = useState("connecting");
  const [connectionQuality, setConnectionQuality] = useState("good");
  const [videoQuality, setVideoQuality] = useState("auto");
  const [duration, setDuration] = useState(0);
  const [callStartedAt, setCallStartedAt] = useState(null);

  const socketRef = useRef(null);
  const localStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const iceRestartAttemptsRef = useRef(new Map());
  const participantIdRef = useRef(null);
  const videoQualityRef = useRef("auto");
  const retryTimerRef = useRef(null);
  const reconnectAttemptsRef = useRef(0);
  const videosRef = useRef(new Map());
  const statusRef = useRef({});
  const screenTrackRef = useRef(null);
  const speakingRef = useRef(false);
  const connectSocketRef = useRef(null);
  const activeRoomId = routeRoomId || roomId;

  const send = useCallback((message) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }, []);

  const updateParticipantStatus = useCallback((status) => {
    send({ type: "status", status: { ...statusRef.current, ...status } });
  }, [send]);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const foundDevices = await navigator.mediaDevices.enumerateDevices();
      setDevices(foundDevices.filter((device) => device.kind === "videoinput"));
      setAudioDevices(foundDevices.filter((device) => device.kind === "audioinput"));
    } catch (deviceError) {
      console.error("Unable to list call devices:", deviceError);
      setError("Unable to list available camera and microphone devices.");
    }
  }, []);

  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return undefined;
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    return () => navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
  }, [refreshDevices]);

  useEffect(() => {
    statusRef.current = { muted, cameraOff, raisedHand, sharingScreen, speaking: speakingRef.current, connection: connectionState };
  }, [cameraOff, connectionState, muted, raisedHand, sharingScreen]);

  const closePeerConnections = useCallback(() => {
    peerConnectionsRef.current.forEach((connection) => connection.close());
    peerConnectionsRef.current.clear();
    pendingCandidatesRef.current.clear();
    iceRestartAttemptsRef.current.clear();
    participantIdRef.current = null;
    setRemoteStreams({});
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (screenTrackRef.current) screenTrackRef.current.onended = null;
    screenTrackRef.current?.stop();
    screenTrackRef.current = null;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    setLocalStream(null);
    setSharingScreen(false);
  }, []);

  const addPeerConnection = useCallback((peerId) => {
    const existing = peerConnectionsRef.current.get(peerId);
    if (existing) return existing;
    const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const stream = localStreamRef.current;
    stream?.getTracks().forEach((track) => connection.addTrack(track, stream));
    if (!stream?.getAudioTracks().length) connection.addTransceiver("audio", { direction: "sendrecv" });
    if (!stream?.getVideoTracks().length) connection.addTransceiver("video", { direction: "sendrecv" });
    connection.onicecandidate = (event) => {
      if (event.candidate) send({ type: "signal", to: peerId, signal: { type: "candidate", candidate: event.candidate } });
    };
    connection.ontrack = (event) => {
      const remote = event.streams[0] || new MediaStream([event.track]);
      setRemoteStreams((current) => ({ ...current, [peerId]: remote }));
    };
    connection.onconnectionstatechange = () => {
      const status = connection.connectionState === "connected" ? "connected"
        : connection.connectionState === "failed" ? "reconnecting"
          : connection.connectionState === "disconnected" ? "poor" : "connecting";
      if (status === "connected") {
        iceRestartAttemptsRef.current.delete(peerId);
      }
      if (status === "reconnecting") {
        setParticipants((current) => current.map((person) => person.id === peerId ? { ...person, connection: "poor" } : person));
        setConnectionQuality("poor");
        updateParticipantStatus({ connection: "poor" });
        if (connection.connectionState === "failed" && participantIdRef.current < peerId) {
          const attempts = iceRestartAttemptsRef.current.get(peerId) || 0;
          if (attempts < 2 && connection.signalingState === "stable") {
            iceRestartAttemptsRef.current.set(peerId, attempts + 1);
            connection.createOffer({ iceRestart: true })
              .then((offer) => connection.setLocalDescription(offer))
              .then(() => send({
                type: "signal",
                to: peerId,
                signal: { type: "offer", sdp: connection.localDescription }
              }))
              .catch((restartError) => {
                console.error("Unable to restart the call connection:", restartError);
                setError("Call connection failed. Check your network or configure a TURN server.");
              });
          } else if (attempts >= 2) {
            setError("Call connection failed. Check your network or configure a TURN server.");
          }
        }
      }
    };
    peerConnectionsRef.current.set(peerId, connection);
    return connection;
  }, [send, updateParticipantStatus]);

  const startOffer = useCallback(async (peerId) => {
    const connection = addPeerConnection(peerId);
    const offer = await connection.createOffer();
    await connection.setLocalDescription(offer);
    send({ type: "signal", to: peerId, signal: { type: "offer", sdp: connection.localDescription } });
  }, [addPeerConnection, send]);

  const handleMessage = useCallback(async (message) => {
    if (message.type === "error") {
      setError(message.message);
    } else if (message.type === "joined") {
      participantIdRef.current = message.participant.id;
      setParticipantId(message.participant.id);
      setIsHost(message.participant.isHost);
      setPermissions(message.permissions || { chat: true, screenShare: true });
      setMeetingLocked(Boolean(message.locked));
      setParticipants(message.participants.map((person) => ({ ...person, muted: false, cameraOff: false, connection: "connecting" })));
      setJoined(true);
      setCallStartedAt(message.startedAt);
      setConnectionState("connected");
      updateParticipantStatus({
        muted: statusRef.current.muted,
        cameraOff: statusRef.current.cameraOff,
        raisedHand: statusRef.current.raisedHand,
        sharingScreen: statusRef.current.sharingScreen,
        speaking: speakingRef.current,
        connection: "good"
      });
      reconnectAttemptsRef.current = 0;
      for (const person of message.participants) {
        if (person.id !== message.participant.id) await startOffer(person.id);
      }
    } else if (message.type === "participant-joined") {
      setParticipants((current) => current.some((person) => person.id === message.participant.id) ? current : [...current, { ...message.participant, muted: false, cameraOff: false, connection: "connecting" }]);
    } else if (message.type === "participant-left") {
      peerConnectionsRef.current.get(message.participantId)?.close();
      peerConnectionsRef.current.delete(message.participantId);
      setRemoteStreams((current) => {
        const next = { ...current };
        delete next[message.participantId];
        return next;
      });
      setParticipants((current) => current.filter((person) => person.id !== message.participantId));
    } else if (message.type === "participant-status") {
      setParticipants((current) => current.map((person) => person.id === message.participantId ? { ...person, ...message.status } : person));
    } else if (message.type === "participant-role") {
      setParticipants((current) => current.map((person) => person.id === message.participantId ? { ...person, isHost: message.isHost } : person));
    } else if (message.type === "host-status") {
      setIsHost(message.isHost);
    } else if (message.type === "meeting-lock") {
      setMeetingLocked(message.locked);
    } else if (message.type === "permissions") {
      setPermissions(message.permissions);
    } else if (message.type === "removed") {
      setError(message.message);
      socketRef.current?.close();
      closePeerConnections();
      stopLocalMedia();
      setJoined(false);
    } else if (message.type === "meeting-ended") {
      setError("The host ended this meeting.");
      socketRef.current?.close();
      closePeerConnections();
      stopLocalMedia();
      setJoined(false);
    } else if (message.type === "force-mute") {
      localStreamRef.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
      setMuted(true);
      updateParticipantStatus({ muted: true });
    } else if (message.type === "chat-message") {
      setMessages((current) => [...current, message.message]);
    } else if (message.type === "signal") {
      const connection = addPeerConnection(message.from);
      if (message.signal.type === "offer") {
        await connection.setRemoteDescription(message.signal.sdp);
        const pending = pendingCandidatesRef.current.get(message.from) || [];
        for (const candidate of pending) await connection.addIceCandidate(candidate);
        pendingCandidatesRef.current.delete(message.from);
        const answer = await connection.createAnswer();
        await connection.setLocalDescription(answer);
        send({ type: "signal", to: message.from, signal: { type: "answer", sdp: connection.localDescription } });
      } else if (message.signal.type === "answer") {
        await connection.setRemoteDescription(message.signal.sdp);
        const pending = pendingCandidatesRef.current.get(message.from) || [];
        for (const candidate of pending) await connection.addIceCandidate(candidate);
        pendingCandidatesRef.current.delete(message.from);
      } else if (message.signal.type === "candidate") {
        if (connection.remoteDescription) await connection.addIceCandidate(message.signal.candidate);
        else pendingCandidatesRef.current.set(message.from, [...(pendingCandidatesRef.current.get(message.from) || []), message.signal.candidate]);
      }
    }
  }, [addPeerConnection, closePeerConnections, send, startOffer, stopLocalMedia, updateParticipantStatus]);

  const connectSocket = useCallback(async (token, currentRoomId, displayName) => {
    const backendUrl = new URL(import.meta.env.VITE_API_ORIGIN || API_ORIGIN);
    const scheme = backendUrl.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${scheme}//${backendUrl.host}/ws/calls`);
    socketRef.current = socket;
    setConnectionState("connecting");
    socket.onopen = () => socket.send(JSON.stringify({ type: "authenticate", token, roomId: currentRoomId, displayName }));
    socket.onmessage = async (event) => {
      try {
        await handleMessage(JSON.parse(event.data));
      } catch (socketError) {
        console.error("Call signaling message failed:", socketError);
        setError("A call connection error occurred. Please reconnect.");
      }
    };
    socket.onerror = () => setConnectionState("reconnecting");
    socket.onclose = (event) => {
      if (!socketRef.current || socketRef.current !== socket) return;
      socketRef.current = null;
      closePeerConnections();
      if ([1000, 4401, 4403].includes(event.code)) {
        if (event.code !== 1000) setJoined(false);
        return;
      }
      setConnectionState("reconnecting");
      if (reconnectAttemptsRef.current >= 5) {
        setError("Connection lost. Refresh the page to try joining again.");
        setJoined(false);
        return;
      }
      reconnectAttemptsRef.current += 1;
      retryTimerRef.current = window.setTimeout(() => {
        user?.getIdToken().then((freshToken) => connectSocketRef.current?.(freshToken, currentRoomId, displayName))
          .catch((tokenError) => setError(tokenError.message || "Unable to reconnect."));
      }, Math.min(1000 * reconnectAttemptsRef.current, 5000));
    };
  }, [closePeerConnections, handleMessage, user]);

  useEffect(() => {
    let active = true;
    if (!user || !routeRoomId) return undefined;
    connectSocketRef.current = connectSocket;

    const join = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Camera and microphone access requires a supported browser and a secure connection.");
        }
        let stream = new MediaStream();
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: AUDIO_CONSTRAINTS,
            video: getVideoConstraints(videoQualityRef.current, undefined, "user")
          });
        } catch (mediaError) {
          console.warn("Unable to access camera and microphone together:", mediaError);
          const permissionErrors = [];
          for (const constraints of [
            { audio: AUDIO_CONSTRAINTS, video: false },
            { audio: false, video: getVideoConstraints(videoQualityRef.current, undefined, "user") }
          ]) {
            try {
              const partialStream = await navigator.mediaDevices.getUserMedia(constraints);
              partialStream.getTracks().forEach((track) => stream.addTrack(track));
            } catch (deviceError) {
              permissionErrors.push(deviceError);
              console.warn("Unable to access an individual call device:", deviceError);
            }
          }
          if (!stream.getAudioTracks().length || !stream.getVideoTracks().length) {
            const unavailable = [
              !stream.getAudioTracks().length && "microphone",
              !stream.getVideoTracks().length && "camera"
            ].filter(Boolean);
            setError(`${unavailable.join(" and ")} access was denied or unavailable. You can still join and enable a device later.`);
          }
          if (!stream.getTracks().length && permissionErrors.length === 0) setError("No camera or microphone is available.");
        }
        if (!active) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        localStreamRef.current = stream;
        setLocalStream(stream);
        const audioUnavailable = !stream.getAudioTracks().length;
        const cameraUnavailable = !stream.getVideoTracks().length;
        setMuted(audioUnavailable);
        setCameraOff(cameraUnavailable);
        statusRef.current = { ...statusRef.current, muted: audioUnavailable, cameraOff: cameraUnavailable };
        await refreshDevices();
        const token = await user.getIdToken();
        await connectSocket(token, routeRoomId, user.displayName || user.email?.split("@")[0] || "Participant");
      } catch (joinError) {
        console.error("Unable to join video call:", joinError);
        if (active) setError(joinError.message || "Unable to access your camera or microphone.");
      }
    };

    const changeVideoQuality = async (quality) => {
      const track = localStreamRef.current?.getVideoTracks()[0];
      if (track) {
        try {
          await track.applyConstraints(getVideoConstraints(quality));
        } catch (qualityError) {
          setError(qualityError.message || "Unable to change camera quality.");
          return;
        }
      }
      videoQualityRef.current = quality;
      setVideoQuality(quality);
      setError("");
    };

    join();
    return () => {
      active = false;
      if (connectSocketRef.current === connectSocket) connectSocketRef.current = null;
      clearTimeout(retryTimerRef.current);
      socketRef.current?.close();
      socketRef.current = null;
      closePeerConnections();
      stopLocalMedia();
    };
  }, [closePeerConnections, connectSocket, refreshDevices, routeRoomId, stopLocalMedia, user]);

  useEffect(() => {
    if (!callStartedAt) return undefined;
    const updateDuration = () => setDuration(Math.floor((Date.now() - callStartedAt) / 1000));
    updateDuration();
    const timer = window.setInterval(updateDuration, 1000);
    return () => window.clearInterval(timer);
  }, [callStartedAt]);

  useEffect(() => {
    if (!localStream) return undefined;
    const audioTrack = localStream.getAudioTracks()[0];
    if (!audioTrack || typeof AudioContext === "undefined") return undefined;
    const context = new AudioContext();
    const source = context.createMediaStreamSource(new MediaStream([audioTrack]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let previousSpeaking = false;
    const timer = window.setInterval(() => {
      analyser.getByteTimeDomainData(samples);
      const rms = Math.sqrt(samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0) / samples.length);
      const speaking = !muted && rms > 0.045;
      if (speaking !== previousSpeaking) {
        previousSpeaking = speaking;
        speakingRef.current = speaking;
        updateParticipantStatus({ speaking });
      }
    }, 350);
    context.resume().catch((audioError) => console.error("Unable to start speaking detection:", audioError));
    return () => {
      clearInterval(timer);
      source.disconnect();
      context.close().catch((audioError) => console.error("Unable to close audio analysis:", audioError));
    };
  }, [localStream, muted, updateParticipantStatus]);

  useEffect(() => {
    if (!joined) return undefined;
    const inspectConnections = async () => {
      let poorConnection = false;
      for (const [peerId, connection] of peerConnectionsRef.current) {
        try {
          const stats = await connection.getStats();
          let roundTripTime = 0;
          let packetsLost = 0;
          let packetsReceived = 0;
          stats.forEach((report) => {
            if (report.type === "candidate-pair" && report.state === "succeeded" && report.nominated) {
              roundTripTime = report.currentRoundTripTime || 0;
            }
            if (report.type === "inbound-rtp") {
              packetsLost += report.packetsLost || 0;
              packetsReceived += report.packetsReceived || 0;
            }
          });
          const lossRate = packetsLost / Math.max(1, packetsLost + packetsReceived);
          const peerIsPoor = roundTripTime > 0.4 || lossRate > 0.08 || ["failed", "disconnected"].includes(connection.connectionState);
          poorConnection = poorConnection || peerIsPoor;
          const videoSender = getVideoSender(connection);
          const parameters = videoSender?.getParameters();
          if (parameters?.encodings?.length) {
            const perPeerBitrate = Math.floor(2400000 / Math.max(1, peerConnectionsRef.current.size));
            parameters.encodings = parameters.encodings.map((encoding) => ({
              ...encoding,
              maxBitrate: Math.min(peerIsPoor ? 500000 : 1500000, perPeerBitrate),
              maxFramerate: 24
            }));
            parameters.degradationPreference = "maintain-framerate";
            await videoSender.setParameters(parameters);
          }
          setParticipants((current) => current.map((person) => person.id === peerId ? { ...person, connection: peerIsPoor ? "poor" : "good" } : person));
        } catch (statsError) {
          console.error("Unable to read call connection quality:", statsError);
        }
      }
      const nextQuality = poorConnection ? "poor" : "good";
      setConnectionQuality(nextQuality);
      updateParticipantStatus({ connection: nextQuality });
    };
    const timer = window.setInterval(() => { inspectConnections(); }, 5000);
    inspectConnections();
    return () => window.clearInterval(timer);
  }, [joined, updateParticipantStatus]);

  useEffect(() => {
    if (localStream && videosRef.current.has("local")) videosRef.current.get("local").srcObject = localStream;
  }, [localStream]);

  useEffect(() => {
    Object.entries(remoteStreams).forEach(([id, stream]) => {
      const element = videosRef.current.get(id);
      if (element && element.srcObject !== stream) element.srcObject = stream;
    });
  }, [remoteStreams]);

  useEffect(() => {
    updateParticipantStatus({ muted, cameraOff, raisedHand, sharingScreen, connection: connectionState });
  }, [cameraOff, connectionState, muted, raisedHand, sharingScreen, updateParticipantStatus]);

  const createMeeting = () => {
    const nextRoomId = crypto.randomUUID();
    setError("");
    setRoomId(nextRoomId);
    navigate(`/call/${nextRoomId}`);
  };

  const toggleMicrophone = async () => {
    const existingTrack = localStreamRef.current?.getAudioTracks()[0];
    if (existingTrack) {
      const nextMuted = !muted;
      existingTrack.enabled = !nextMuted;
      setMuted(nextMuted);
      return;
    }

    await switchMicrophone(selectedAudioDevice);
  };

  const switchMicrophone = async (deviceId) => {
    try {
      const audio = deviceId
        ? { ...AUDIO_CONSTRAINTS, deviceId: { exact: deviceId } }
        : AUDIO_CONSTRAINTS;
      const microphoneStream = await navigator.mediaDevices.getUserMedia({ audio, video: false });
      const microphoneTrack = microphoneStream.getAudioTracks()[0];
      if (!microphoneTrack) throw new Error("No microphone track was returned by the browser.");
      const stream = localStreamRef.current || new MediaStream();
      const previousTrack = stream.getAudioTracks()[0];
      const nextMuted = previousTrack ? muted : false;
      const replacements = Array.from(peerConnectionsRef.current.values(), async (connection) => {
        const sender = getAudioSender(connection);
        if (sender) await sender.replaceTrack(microphoneTrack);
        else connection.addTrack(microphoneTrack, microphoneStream);
      });
      await Promise.all(replacements);
      if (previousTrack) {
        stream.removeTrack(previousTrack);
        previousTrack.stop();
      }
      stream.addTrack(microphoneTrack);
      microphoneTrack.enabled = !nextMuted;
      localStreamRef.current = stream;
      setLocalStream(new MediaStream(stream.getTracks()));
      setMuted(nextMuted);
      setSelectedAudioDevice(deviceId || "");
      setError("");
      await refreshDevices();
    } catch (microphoneError) {
      setError(microphoneError.message || "Unable to switch microphones.");
    }
  };

  const toggleCamera = async () => {
    const existingTrack = localStreamRef.current?.getVideoTracks()[0];
    if (!existingTrack) {
      try {
        const cameraStream = await navigator.mediaDevices.getUserMedia({
          video: getVideoConstraints(videoQualityRef.current, undefined, "user"),
          audio: false
        });
        const track = cameraStream.getVideoTracks()[0];
        localStreamRef.current.addTrack(track);
        peerConnectionsRef.current.forEach((connection) => {
          const sender = getVideoSender(connection);
          if (sender) sender.replaceTrack(track);
        });
        setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
        setCameraOff(false);
        await refreshDevices();
        return;
      } catch (cameraError) {
        setError(cameraError.message || "Unable to enable the camera.");
        return;
      }
    }
    const nextOff = !cameraOff;
    if (existingTrack) existingTrack.enabled = !nextOff;
    setCameraOff(nextOff);
  };

  const switchCamera = async (deviceId) => {
    try {
      const previousTrack = localStreamRef.current?.getVideoTracks()[0];
      const currentFacingMode = previousTrack?.getSettings().facingMode;
      const replacement = await navigator.mediaDevices.getUserMedia({
        video: getVideoConstraints(
          videoQualityRef.current,
          deviceId,
          deviceId ? undefined : currentFacingMode === "environment" ? "user" : "environment"
        ),
        audio: false
      });
      const nextTrack = replacement.getVideoTracks()[0];
      if (!nextTrack) return;
      await Promise.all(Array.from(peerConnectionsRef.current.values(), async (connection) => {
        const sender = getVideoSender(connection);
        if (sender) await sender.replaceTrack(nextTrack);
      }));
      if (screenTrackRef.current) {
        screenTrackRef.current.onended = null;
        screenTrackRef.current.stop();
        screenTrackRef.current = null;
      }
      if (previousTrack) {
        localStreamRef.current.removeTrack(previousTrack);
        previousTrack.stop();
      }
      localStreamRef.current.addTrack(nextTrack);
      setLocalStream(new MediaStream(localStreamRef.current.getTracks()));
      setCameraOff(false);
      setSharingScreen(false);
      setError("");
      replacement.getTracks().filter((track) => track !== nextTrack).forEach((track) => track.stop());
      await refreshDevices();
    } catch (deviceError) {
      setError(deviceError.message || "Unable to switch camera.");
    }
  };

  const toggleScreenShare = async () => {
    if (!permissions.screenShare) {
      setError("Screen sharing is disabled by the host.");
      return;
    }
    try {
      if (sharingScreen) {
        const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
        await Promise.all(Array.from(peerConnectionsRef.current.values(), async (connection) => {
          const sender = getVideoSender(connection);
          if (sender) await sender.replaceTrack(cameraTrack || null);
        }));
        const localVideo = videosRef.current.get("local");
        if (localVideo) localVideo.srcObject = localStreamRef.current;
        if (screenTrackRef.current) screenTrackRef.current.onended = null;
        screenTrackRef.current?.stop();
        screenTrackRef.current = null;
        setSharingScreen(false);
        return;
      }
      const screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = screenStream.getVideoTracks()[0];
      screenTrackRef.current = screenTrack;
      const localVideo = videosRef.current.get("local");
      if (localVideo) localVideo.srcObject = screenStream;
      await Promise.all(Array.from(peerConnectionsRef.current.values(), async (connection) => {
        const sender = getVideoSender(connection);
        if (sender) await sender.replaceTrack(screenTrack);
      }));
      screenTrack.onended = () => {
        const cameraTrack = localStreamRef.current?.getVideoTracks()[0];
        peerConnectionsRef.current.forEach((connection) => {
          const sender = getVideoSender(connection);
          if (sender) sender.replaceTrack(cameraTrack || null);
        });
        screenTrackRef.current = null;
        if (localVideo) localVideo.srcObject = localStreamRef.current;
        setSharingScreen(false);
      };
      setSharingScreen(true);
    } catch (shareError) {
      if (shareError.name !== "NotAllowedError") setError(shareError.message || "Unable to share your screen.");
    }
  };

  const leaveCall = (endForEveryone = false) => {
    if (endForEveryone && isHost) moderate("end");
    clearTimeout(retryTimerRef.current);
    socketRef.current?.close(1000, "Participant left");
    socketRef.current = null;
    closePeerConnections();
    stopLocalMedia();
    setJoined(false);
    navigate("/call");
  };

  const sendChat = (event) => {
    event.preventDefault();
    const text = messageText.trim();
    if (!text) return;
    send({ type: "chat", text });
    setMessageText("");
  };

  const sendFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > FILE_LIMIT) {
      setError("Files shared in chat must be 32 KB or smaller.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => send({ type: "file", text: file.name, dataUrl: reader.result, mimeType: file.type });
    reader.onerror = () => setError("Unable to read the selected file.");
    reader.readAsDataURL(file);
  };

  const moderate = (action, targetId, value) => send({ type: "moderate", action, targetId, value });

  const copyInvite = async () => {
    const url = `${window.location.origin}/call/${activeRoomId}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: "Join my PlayTime call",
          text: "Join my video call on PlayTime",
          url
        });
        setError("Meeting invite shared.");
        return;
      }
      if (!navigator.clipboard?.writeText) throw new Error("Sharing is unavailable in this browser.");
      await navigator.clipboard.writeText(url);
      setError("Meeting invite copied.");
    } catch (clipboardError) {
      if (clipboardError.name === "AbortError") return;
      setError(`Unable to share invite. Copy this link: ${url}`);
    }
  };

  const formatDuration = (value) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;

  if (!user) {
    return <main className="call-lobby"><h1>Video calls</h1><p>Sign in to create or join a secure meeting.</p><Link className="call-primary" to="/login">Sign in</Link></main>;
  }

  if (!routeRoomId) {
    return (
      <main className="call-lobby">
        <span className="call-eyebrow">MYTUBE MEET</span>
        <h1>Meet face to face</h1>
        <p>Start a private video call or join using a meeting link.</p>
        <button className="call-primary" type="button" onClick={createMeeting}>＋ Start a meeting</button>
        <form className="join-meeting-form" onSubmit={(event) => { event.preventDefault(); if (roomId.trim()) navigate(`/call/${roomId.trim()}`); }}>
          <label htmlFor="meeting-id">Have a meeting ID?</label>
          <div><input id="meeting-id" value={roomId} onChange={(event) => setRoomId(event.target.value)} placeholder="Paste meeting ID" /><button type="submit">Join</button></div>
        </form>
        {error && <p className="call-error" role="status">{error}</p>}
      </main>
    );
  }

  if (!joined) {
    return <main className="call-lobby"><div className="call-loader" /><h1>{connectionState === "reconnecting" ? "Reconnecting to meeting…" : "Joining meeting…"}</h1><p>{error}</p><button className="call-secondary" type="button" onClick={() => navigate("/call")}>Back</button></main>;
  }

  return (
    <main className="call-layout">
      <header className="call-header">
        <div><strong>PlayTime Rooms</strong><span>Room {activeRoomId.slice(0, 8)}</span></div>
        <div className="call-header-status"><span className={`connection-dot ${connectionState}`} />{connectionState} · Quality {connectionQuality} · {formatDuration(duration)}<button type="button" onClick={copyInvite}>Copy invite</button></div>
      </header>
      {error && <p className="call-toast" role="status">{error}<button onClick={() => setError("")} aria-label="Dismiss message">×</button></p>}
      <section className="call-stage">
        <div className={`call-tiles ${participants.length > 2 ? "many-participants" : ""}`}>
          <article className="call-tile local-tile">
            <video className={sharingScreen ? "" : "local-camera-preview"} ref={(element) => { if (element) { videosRef.current.set("local", element); element.srcObject = localStream; } }} autoPlay playsInline muted />
            {(cameraOff || !localStream?.getVideoTracks().length) && <div className="call-avatar">{(user.displayName || user.email || "Y").charAt(0).toUpperCase()}</div>}
            <div className="tile-label">{user.displayName || user.email || "You"} (You){muted && " · Mic off"}{cameraOff && " · Camera off"}{sharingScreen && " · Sharing screen"}</div>
            {raisedHand && <span className="raised-hand-badge">✋</span>}
          </article>
          {participants.filter((person) => person.id !== participantId).map((person) => (
            <article className="call-tile" key={person.id}>
              {remoteStreams[person.id] && <video className={person.cameraOff ? "hidden-video" : ""} ref={(element) => { if (element) { videosRef.current.set(person.id, element); element.srcObject = remoteStreams[person.id]; } }} autoPlay playsInline />}
              {!remoteStreams[person.id] || person.cameraOff ? <div className="call-avatar">{person.name.charAt(0).toUpperCase()}</div> : null}
              <div className="tile-label">{person.name}{person.isHost ? " · Host" : ""}{person.speaking && <span className="speaking-indicator"> · Speaking</span>}{person.muted && " · Mic off"}{person.cameraOff && " · Camera off"}{person.connection === "poor" && " · Unstable connection"}</div>
              {person.raisedHand && <span className="raised-hand-badge">✋</span>}
              {isHost && person.id !== participantId && (
                <div className="participant-moderation">
                  <button type="button" onClick={() => moderate("mute", person.id)}>Mute</button>
                  <button type="button" onClick={() => moderate("cohost", person.id, !person.isHost)}>{person.isHost ? "Remove co-host" : "Make co-host"}</button>
                  <button type="button" onClick={() => moderate("remove", person.id)}>Remove</button>
                </div>
              )}
            </article>
          ))}
        </div>
        <aside className={`call-sidebar ${!activePanel ? "sidebar-hidden" : ""}`}>
          <nav><button className={activePanel === "people" ? "selected" : ""} onClick={() => setActivePanel("people")}>People ({participants.length})</button><button className={activePanel === "chat" ? "selected" : ""} onClick={() => setActivePanel("chat")}>Chat</button><button className="close-sidebar" onClick={() => setActivePanel("")} aria-label="Close panel">×</button></nav>
          {activePanel === "people" && <div className="people-panel">
            <button type="button" className="invite-button" onClick={copyInvite}>＋ Invite participants</button>
            {isHost && <div className="host-settings">
              <button type="button" onClick={() => { const next = !meetingLocked; setMeetingLocked(next); moderate("lock", null, next); }}>{meetingLocked ? "Unlock meeting" : "Lock meeting"}</button>
              <label><input type="checkbox" checked={permissions.chat} onChange={(event) => { const next = { ...permissions, chat: event.target.checked }; setPermissions(next); send({ type: "moderate", action: "permissions", permissions: next }); }} /> Allow chat</label>
              <label><input type="checkbox" checked={permissions.screenShare} onChange={(event) => { const next = { ...permissions, screenShare: event.target.checked }; setPermissions(next); send({ type: "moderate", action: "permissions", permissions: next }); }} /> Allow screen sharing</label>
            </div>}
            {participants.map((person) => <p className="participant-row" key={person.id}><span>{person.name}{person.id === participantId ? " (You)" : ""}</span><span>{person.muted ? "Muted" : "Mic on"}{person.isHost ? " · Host" : ""}</span></p>)}
          </div>}
          {activePanel === "chat" && <div className="chat-panel">
            <div className="chat-messages">{messages.map((item) => <div className="chat-message" key={item.id}><strong>{item.senderName}</strong>{item.kind === "file" ? <a href={item.dataUrl} download={item.text}>{item.text} (download)</a> : <p>{item.text}</p>}<small>{new Date(item.sentAt).toLocaleTimeString()}</small></div>)}</div>
            <form onSubmit={sendChat}><input value={messageText} onChange={(event) => setMessageText(event.target.value)} placeholder="Send a message or emoji" maxLength={2000} /><button type="submit" disabled={!permissions.chat}>Send</button><label className="file-share-button" title="Share a file">＋<input type="file" onChange={sendFile} disabled={!permissions.chat} /></label></form>
            {!permissions.chat && <small>Chat is disabled by the host.</small>}
          </div>}
        </aside>
      </section>
      <footer className="call-controls">
        <button type="button" onClick={toggleMicrophone} aria-label={muted ? "Unmute microphone" : "Mute microphone"}>{muted ? "Mic off" : "Mic on"}</button>
        <button type="button" onClick={toggleCamera} aria-label={cameraOff ? "Enable camera" : "Disable camera"}>{cameraOff ? "Camera off" : "Camera on"}</button>
        <button type="button" onClick={() => switchCamera()} aria-label="Switch front or rear camera">Flip camera</button>
        <select aria-label="Video quality" value={videoQuality} onChange={(event) => changeVideoQuality(event.target.value)}>
          <option value="auto">Auto quality</option>
          <option value="720p">Clear 720p</option>
          <option value="360p">Smooth 360p</option>
        </select>
        <select aria-label="Switch camera" value="" onChange={(event) => switchCamera(event.target.value)}><option value="" disabled>Switch camera</option>{devices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Camera ${index + 1}`}</option>)}</select>
        <select aria-label="Switch microphone" value={selectedAudioDevice} onChange={(event) => switchMicrophone(event.target.value)}><option value="">Default microphone</option>{audioDevices.map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}</select>
        <button type="button" onClick={toggleScreenShare} disabled={!permissions.screenShare || !navigator.mediaDevices?.getDisplayMedia}>{sharingScreen ? "Stop sharing" : "Share screen"}</button>
        <button type="button" onClick={() => { const next = !raisedHand; setRaisedHand(next); updateParticipantStatus({ raisedHand: next }); }}>{raisedHand ? "Lower hand" : "Raise hand"}</button>
        <button type="button" onClick={() => setActivePanel(activePanel === "people" ? "" : "people")}>People</button>
        <button type="button" onClick={() => setActivePanel(activePanel === "chat" ? "" : "chat")}>Chat</button>
        <button type="button" className="leave-call-button" onClick={() => leaveCall(isHost)}>{isHost ? "End meeting" : "Leave call"}</button>
      </footer>
    </main>
  );
}

export default Call;
