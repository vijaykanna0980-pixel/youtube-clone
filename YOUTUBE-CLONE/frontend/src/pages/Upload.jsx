
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function Upload() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Education");
  const [video, setVideo] = useState(null);
  const [thumbnail, setThumbnail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");

  const handleUpload = async (e) => {
    e.preventDefault();

    if (!user) {
      setMessage("Please login before uploading.");
      return;
    }

    if (!video) {
      setMessage("Please select a video.");
      return;
    }

    try {
      setLoading(true);
      setMessage("");

      const token = await user.getIdToken();

      const formData = new FormData();
      formData.append("title", title);
      formData.append("description", description);
      formData.append("category", category);
      formData.append("video", video);

      if (thumbnail) {
        formData.append("thumbnail", thumbnail);
      }

      const response = await fetch(
        "http://localhost:5000/api/videos/upload",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: formData,
        }
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Upload failed");
      }

      setMessage("Video uploaded successfully!");

      setTimeout(() => {
        navigate("/");
      }, 1200);

    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="upload-page">
      <div className="upload-container">

        <h1>Upload Video</h1>
        <p className="upload-subtitle">
          Share your videos with the world.
        </p>

        <form onSubmit={handleUpload}>

          <label>Video Title</label>
          <input
            type="text"
            placeholder="Enter video title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />

          <label>Description</label>
          <textarea
            placeholder="Write about your video"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows="4"
          />

          <label>Category</label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option>Education</option>
            <option>Technology</option>
            <option>Entertainment</option>
            <option>Gaming</option>
            <option>Music</option>
            <option>Sports</option>
            <option>Other</option>
          </select>

          <label>Select Video</label>
          <input
            type="file"
            accept="video/*"
            onChange={(e) => setVideo(e.target.files[0])}
            required
          />

          <label>Select Thumbnail (Optional)</label>
          <input
            type="file"
            accept="image/*"
            onChange={(e) => setThumbnail(e.target.files[0])}
          />

          {message && (
            <p className="upload-message">{message}</p>
          )}

          <button type="submit" disabled={loading}>
            {loading ? "Uploading..." : "Upload Video"}
          </button>

        </form>

      </div>
    </div>
  );
}

export default Upload;