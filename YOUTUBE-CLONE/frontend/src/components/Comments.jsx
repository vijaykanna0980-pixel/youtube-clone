
import { useEffect, useState } from "react";
import { auth } from "../services/firebase";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";
import "./Comments.css";

const API = `${API_ORIGIN}/api/comments`;
const commentLanguages = [
    ["en", "English"],
    ["hi", "Hindi"],
    ["ta", "Tamil"],
    ["te", "Telugu"],
    ["ml", "Malayalam"],
    ["kn", "Kannada"],
    ["fr", "French"],
    ["es", "Spanish"],
    ["de", "German"]
];

const getBrowserLanguage = () => {
    const language = navigator.language?.split("-")[0]?.toLowerCase();
    return commentLanguages.some(([code]) => code === language) ? language : "en";
};

const getPreferredTranslationLanguage = () => {
    try {
        const savedLanguage = window.localStorage.getItem("comments.translationLanguage");
        if (commentLanguages.some(([code]) => code === savedLanguage)) return savedLanguage;
    } catch {
        // Use the browser language when storage is unavailable.
    }
    return getBrowserLanguage();
};

function Comments({ videoId }) {
    const [comments, setComments] = useState([]);
    const [text, setText] = useState("");
    const [sort, setSort] = useState("newest");
    const [loading, setLoading] = useState(false);

    const [replyTo, setReplyTo] = useState(null);
    const [replyText, setReplyText] = useState("");

    const [editingId, setEditingId] = useState(null);
    const [editText, setEditText] = useState("");

    const [message, setMessage] = useState("");
    const [captcha, setCaptcha] = useState(null);
    const [captchaAnswer, setCaptchaAnswer] = useState("");

    // Translation states
    const [targetLanguage, setTargetLanguage] = useState(getPreferredTranslationLanguage);
    const [commentLanguage, setCommentLanguage] = useState(getBrowserLanguage());
    const [translations, setTranslations] = useState({});
    const [translatingId, setTranslatingId] = useState(null);

    // Report states
    const [reportingId, setReportingId] = useState(null);
    const [reportReason, setReportReason] = useState("Spam");
    const [reportDetails, setReportDetails] = useState("");
    const [reportingLoading, setReportingLoading] = useState(false);

    // Get Firebase authentication token
    const getToken = async () => {
        const user = auth?.currentUser;

        if (!user) {
            throw new Error("Please login to continue");
        }

        return await user.getIdToken();
    };

    // Load comments
    const loadComments = async () => {
        try {
            setLoading(true);

            const response = await apiFetch(
                `${API}/${videoId}?sort=${sort}`
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Could not load comments"
                );
            }

            setComments(data.comments || []);

        } catch (error) {
            setMessage(error.message);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (videoId) {
            loadComments();
        }
    }, [videoId, sort]);

    // Translate comment
    const translateComment = async (comment) => {
        try {
            setTranslatingId(comment._id);
            setMessage("");

            const response = await apiFetch(
                `${API_ORIGIN}/api/translate`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json"
                    },
                    body: JSON.stringify({
                        text: comment.text,
                        sourceLanguage: comment.language || "en",
                        targetLanguage
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Translation failed"
                );
            }

            if (!data.translatedText) {
                throw new Error("No translated text received");
            }

            setTranslations(prev => ({
                ...prev,
                [comment._id]: {
                    text: data.translatedText,
                    language: targetLanguage
                }
            }));

        } catch (error) {
            setMessage(error.message);
        } finally {
            setTranslatingId(null);
        }
    };

    // Add comment or reply
    const addComment = async (parentComment = null) => {
        const commentText = parentComment ? replyText : text;

        if (!commentText.trim()) {
            setMessage("Please write a comment first");
            return;
        }

        try {
            const token = await getToken();

            const payload = {
                videoId,
                text: commentText,
                language: commentLanguage,
                parentComment
            };
            if (captcha) {
                payload.captchaId = captcha.challengeId;
                payload.captchaAnswer = captchaAnswer;
            }

            const response = await apiFetch(API, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify(payload)
            });

            const data = await response.json();

            if (!response.ok) {
                if (data.captcha) {
                    setCaptcha(data.captcha);
                    setCaptchaAnswer("");
                }
                throw new Error(
                    data.message || "Comment failed"
                );
            }

            setText("");
            setReplyText("");
            setReplyTo(null);
            setCaptcha(null);
            setCaptchaAnswer("");
            setMessage("Comment added!");

            await loadComments();

        } catch (error) {
            setMessage(error.message);
        }
    };

    // Like or dislike
    const reactToComment = async (commentId, action) => {
        try {
            const token = await getToken();

            const response = await apiFetch(
                `${API}/${commentId}/${action}`,
                {
                    method: "POST",
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Reaction failed"
                );
            }

            await loadComments();

        } catch (error) {
            setMessage(error.message);
        }
    };

    // Edit comment
    const editComment = async (commentId) => {
        try {
            if (!editText.trim()) {
                setMessage("Comment cannot be empty");
                return;
            }

            const token = await getToken();

            const response = await apiFetch(
                `${API}/${commentId}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        text: editText
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Edit failed"
                );
            }

            setEditingId(null);
            setEditText("");

            setTranslations(prev => {
                const updated = { ...prev };
                delete updated[commentId];
                return updated;
            });

            setMessage("Comment updated!");

            await loadComments();

        } catch (error) {
            setMessage(error.message);
        }
    };

    // Delete comment
    const deleteComment = async (commentId) => {
        if (!window.confirm("Delete this comment?")) {
            return;
        }

        try {
            const token = await getToken();

            const response = await apiFetch(
                `${API}/${commentId}`,
                {
                    method: "DELETE",
                    headers: {
                        Authorization: `Bearer ${token}`
                    }
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Delete failed"
                );
            }

            setMessage("Comment deleted!");

            await loadComments();

        } catch (error) {
            setMessage(error.message);
        }
    };

    // Submit comment report
    const reportComment = async (commentId) => {
        try {
            setReportingLoading(true);
            setMessage("");

            const token = await getToken();

            const response = await apiFetch(
                `${API_ORIGIN}/api/comment-reports`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        Authorization: `Bearer ${token}`
                    },
                    body: JSON.stringify({
                        commentId,
                        reason: reportReason,
                        details: reportDetails.trim()
                    })
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message || "Report failed"
                );
            }

            setMessage("Report submitted successfully!");
            setReportingId(null);
            setReportDetails("");
            setReportReason("Spam");

        } catch (error) {
            setMessage(error.message);
        } finally {
            setReportingLoading(false);
        }
    };

    // Start editing
    const startEdit = (comment) => {
        setEditingId(comment._id);
        setEditText(comment.text);
    };

    const currentUid = auth?.currentUser?.uid;

    // Top-level comments
    const topLevelComments = comments.filter(
        comment => !comment.parentComment
    );

    // Get replies
    const getReplies = (commentId) =>
        comments.filter(
            comment =>
                String(comment.parentComment) === String(commentId)
        );

    // Render comments recursively
    const renderComment = (comment) => (
        <div className="comment-item" key={comment._id}>

            {/* User details */}
            <div className="comment-header">

                <img
                    src={
                        comment.authorImage ||
                        "https://placehold.co/40x40?text=User"
                    }
                    alt=""
                    className="comment-avatar"
                />

                <div>
                    <strong>{comment.authorName}</strong>

                    <small>
                        {new Date(
                            comment.createdAt
                        ).toLocaleString()}

                        {comment.authorLocation && ` · ${comment.authorLocation}`}
                        {comment.isEdited && " · Edited"}
                    </small>
                </div>

            </div>

            {/* Edit comment */}
            {comment.status === "removed" ? (
                <p className="comment-text">{comment.text}</p>
            ) : editingId === comment._id ? (

                <div>
                    <textarea
                        value={editText}
                        onChange={e => setEditText(e.target.value)}
                    />

                    <button
                        onClick={() => editComment(comment._id)}
                    >
                        Save
                    </button>

                    <button
                        onClick={() => setEditingId(null)}
                    >
                        Cancel
                    </button>
                </div>

            ) : (

                <>
                    <p className="comment-text">
                        {comment.text}
                    </p>

                    {/* Translated comment */}
                    {translations[comment._id] && (
                        <p className="translated-comment">
                            {translations[comment._id].text}
                        </p>
                    )}

                    {/* Translate button */}
                    <button
                        className="translate-button"
                        onClick={() => translateComment(comment)}
                        disabled={translatingId === comment._id}
                    >
                        {translatingId === comment._id
                            ? "Translating..."
                            : translations[comment._id]
                            ? "Translate again"
                            : "Translate"}
                    </button>
                </>

            )}

            {/* Comment actions */}
            {comment.status !== "removed" && <div className="comment-actions">

                <button
                    onClick={() =>
                        reactToComment(comment._id, "like")
                    }
                >
                    👍 {comment.likes?.length || 0}
                </button>

                <button
                    onClick={() =>
                        reactToComment(comment._id, "dislike")
                    }
                >
                    👎 {comment.dislikes?.length || 0}
                </button>

                <button
                    onClick={() => setReplyTo(comment._id)}
                >
                    Reply
                </button>

                {/* Report button */}
                {currentUid &&
                    currentUid !== comment.authorUid && (
                        <button
                            onClick={() => {
                                setReportingId(
                                    reportingId === comment._id
                                        ? null
                                        : comment._id
                                );

                                setReportDetails("");
                            }}
                        >
                            Report
                        </button>
                    )}

                {/* Owner controls */}
                {currentUid === comment.authorUid && (
                    <>
                        <button
                            onClick={() => startEdit(comment)}
                        >
                            Edit
                        </button>

                        <button
                            onClick={() => deleteComment(comment._id)}
                        >
                            Delete
                        </button>
                    </>
                )}

            </div>}

            {/* Report form */}
            {comment.status !== "removed" && reportingId === comment._id && (
                <div className="report-form">

                    <h4>Report Comment</h4>

                    <label>Reason</label>

                    <select
                        value={reportReason}
                        onChange={e =>
                            setReportReason(e.target.value)
                        }
                    >
                        <option value="Spam">Spam</option>
                        <option value="Harassment">Harassment</option>
                        <option value="Hate speech">Hate speech</option>
                        <option value="Offensive content">Offensive content</option>
                        <option value="Misinformation">
                            Misinformation
                        </option>
                        <option value="Other">Other</option>
                    </select>

                    <textarea
                        placeholder="Additional details (optional)"
                        maxLength={500}
                        value={reportDetails}
                        onChange={e =>
                            setReportDetails(e.target.value)
                        }
                    />

                    <button
                        onClick={() => reportComment(comment._id)}
                        disabled={reportingLoading}
                    >
                        {reportingLoading
                            ? "Submitting..."
                            : "Submit Report"}
                    </button>

                    <button
                        onClick={() => setReportingId(null)}
                        disabled={reportingLoading}
                    >
                        Cancel
                    </button>

                </div>
            )}

            {/* Reply form */}
            {comment.status !== "removed" && replyTo === comment._id && (
                <div className="reply-form">

                    <textarea
                        placeholder="Write a reply..."
                        value={replyText}
                        onChange={e => setReplyText(e.target.value)}
                    />

                    <button
                        onClick={() => addComment(comment._id)}
                    >
                        Send Reply
                    </button>

                    <button
                        onClick={() => setReplyTo(null)}
                    >
                        Cancel
                    </button>

                </div>
            )}

            {/* Nested replies */}
            <div className="replies">
                {getReplies(comment._id).map(reply =>
                    renderComment(reply)
                )}
            </div>

        </div>
    );

    return (
        <section className="comments-section">

            <h2>
                Comments ({topLevelComments.length})
            </h2>

            {message && (
                <p className="comment-message">
                    {message}
                </p>
            )}

            {/* Language selector */}
            <div className="translation-language">

                <label>
                    Translate comments to:
                </label>

                <select
                    value={targetLanguage}
                    onChange={e => {
                        setTargetLanguage(e.target.value);
                        setTranslations({});
                        try {
                            window.localStorage.setItem("comments.translationLanguage", e.target.value);
                        } catch {
                            // Translation remains available for this session.
                        }
                    }}
                >
                    {commentLanguages.map(([code, label]) => (
                        <option key={code} value={code}>{label}</option>
                    ))}
                </select>

            </div>

            {/* Add comment */}
            <div className="comment-input">

                <label htmlFor="comment-language">Comment language:</label>
                <select
                    id="comment-language"
                    value={commentLanguage}
                    onChange={event => setCommentLanguage(event.target.value)}
                >
                    {commentLanguages.map(([code, label]) => (
                        <option key={code} value={code}>{label}</option>
                    ))}
                </select>

                <textarea
                    placeholder="Write a comment..."
                    value={text}
                    maxLength={2000}
                    onChange={e => setText(e.target.value)}
                />

                {captcha && (
                    <div className="comment-captcha">
                        <label htmlFor="comment-captcha-answer">
                            Verification required: {captcha.question}
                        </label>
                        <input
                            id="comment-captcha-answer"
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            value={captchaAnswer}
                            onChange={event => setCaptchaAnswer(event.target.value)}
                        />
                    </div>
                )}

                <button onClick={() => addComment()}>
                    Post Comment
                </button>

            </div>

            {/* Sort comments */}
            <div className="comment-sort">

                <label>
                    Sort comments:
                </label>

                <select
                    value={sort}
                    onChange={e => setSort(e.target.value)}
                >
                    <option value="newest">Newest</option>
                    <option value="oldest">Oldest</option>
                    <option value="mostLiked">Most liked</option>
                    <option value="mostRelevant">Most relevant</option>
                </select>

            </div>

            {loading && (
                <p>Loading comments...</p>
            )}

            {!loading && topLevelComments.length === 0 && (
                <p>
                    No comments yet. Start the conversation!
                </p>
            )}

            {/* Comments list */}
            <div className="comments-list">
                {topLevelComments.map(renderComment)}
            </div>

        </section>
    );
}

export default Comments;
