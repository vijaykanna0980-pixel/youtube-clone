
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { uploadVideoWithProgress } from "../services/videoService";

function Upload() {
  const navigate = useNavigate();
  const { user } = useAuth();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Education");
  const [isPremium, setIsPremium] = useState(false);
  const [minimumPlan, setMinimumPlan] = useState("bronze");
  const [video, setVideo] = useState(null);
  const [thumbnail, setThumbnail] = useState(null);
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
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
      setUploadProgress(0);
      setMessage("");

      const formData = new FormData();
      formData.append("title", title);
      formData.append("description", description);
      formData.append("category", category);
      formData.append("isPremium", String(isPremium));
      formData.append("minimumPlan", minimumPlan);
      formData.append("video", video);

      if (thumbnail) {
        formData.append("thumbnail", thumbnail);
      }

      await uploadVideoWithProgress(formData, user, setUploadProgress);

      setUploadProgress(100);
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
            <option>Courses</option>
            <option>Other</option>
          </select>

          <label className="upload-premium-option">
            <input
              type="checkbox"
              checked={isPremium}
              onChange={(event) => setIsPremium(event.target.checked)}
            />
            Make this a premium video
          </label>

          {isPremium && (
            <>
              <label htmlFor="minimum-plan">Minimum subscription plan</label>
              <select
                id="minimum-plan"
                value={minimumPlan}
                onChange={(event) => setMinimumPlan(event.target.value)}
              >
                <option value="bronze">Bronze</option>
                <option value="silver">Silver</option>
                <option value="gold">Gold</option>
              </select>
            </>
          )}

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

          {loading && (
            <div className="upload-progress-container" aria-live="polite">
              <label htmlFor="video-upload-progress">
                {uploadProgress < 100
                  ? `Uploading video: ${uploadProgress}%`
                  : "Upload complete. Preparing video qualities..."}
              </label>
              <progress
                id="video-upload-progress"
                className="upload-progress"
                max="100"
                value={uploadProgress}
              />
              <span>{uploadProgress}%</span>
            </div>
          )}

          <button type="submit" disabled={loading}>
            {loading
              ? uploadProgress < 100 ? `Uploading ${uploadProgress}%...` : "Preparing video qualities..."
              : "Upload Video"}
          </button>

        </form>

      </div>
    </div>
  );
}

export default Upload;