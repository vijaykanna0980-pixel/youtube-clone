
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import VideoCard from "../components/VideoCard";
import {
  getVideos,
  searchVideos
} from "../services/videoService";

const categories = [
  "All",
  "Music",
  "Gaming",
  "Education",
  "Technology",
  "Sports",
  "Entertainment",
  "News",
  "Movies",
  "Travel"
];

function Home() {
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeCategory, setActiveCategory] = useState("All");

  // Load videos
  const loadVideos = async (category = "All") => {
    try {
      setLoading(true);
      setError("");

      const data =
        category === "All"
          ? await getVideos()
          : await searchVideos(category);

      setVideos(
        Array.isArray(data)
          ? data
          : data?.videos || []
      );

    } catch (err) {
      setError(err.message || "Unable to load videos");
      setVideos([]);
    } finally {
      setLoading(false);
    }
  };

  // Initial loading
  useEffect(() => {
    loadVideos("All");
  }, []);

  // Category selection
  const handleCategory = (category) => {
    setActiveCategory(category);
    loadVideos(category);
  };

  return (
    <main className="home-page">

      {/* HERO SECTION */}
      <section className="home-hero">

        <div className="hero-content">

          <span className="hero-label">
            ✦ YOUR WORLD OF VIDEO
          </span>

          <h1>
            Discover.
            <br />
            <span>Watch.</span> Experience.
          </h1>

          <p>
            Explore amazing videos, discover new creators
            and experience entertainment without limits.
          </p>

          <div className="hero-actions">
            <a href="#explore" className="hero-button">
              Explore Videos →
            </a>

            <Link to="/upload" className="hero-secondary">
              + Upload Video
            </Link>
          </div>

        </div>

        <div className="hero-decoration">
          <div className="hero-circle">
            <span>▶</span>
          </div>
          <div className="hero-glow"></div>
        </div>

      </section>

      {/* CATEGORY SECTION */}
      <section className="category-section">

        <div className="section-heading">
          <div>
            <span className="section-label">
              EXPLORE YOUR INTERESTS
            </span>
            <h2>Browse Categories</h2>
          </div>
        </div>

        <div className="category-list">

          {categories.map((category) => (

            <button
              key={category}
              className={`category-button ${
                activeCategory === category ? "active" : ""
              }`}
              onClick={() => handleCategory(category)}
              disabled={loading}
            >
              {category}
            </button>

          ))}

        </div>

      </section>

      {/* VIDEO SECTION */}
      <section className="videos-section" id="explore">

        <div className="section-heading">

          <div>
            <span className="section-label">
              HANDPICKED FOR YOU
            </span>

            <h2>
              {activeCategory === "All"
                ? "Recommended Videos"
                : activeCategory + " Videos"}
            </h2>
          </div>

          <span className="video-count">
            {videos.length} Videos
          </span>

        </div>

        {/* LOADING */}
        {loading && (
          <div className="home-message">
            <div className="loading-spinner"></div>
            <p>Discovering amazing videos...</p>
          </div>
        )}

        {/* ERROR */}
        {!loading && error && (
          <div className="home-message error-message">
            <h3>Unable to load videos</h3>
            <p>{error}</p>
            <button onClick={() => loadVideos(activeCategory)}>
              Try Again
            </button>
          </div>
        )}

        {/* EMPTY */}
        {!loading && !error && videos.length === 0 && (
          <div className="empty-videos">

            <div className="empty-icon">▶</div>

            <h2>No videos available</h2>

            <p>
              There are no videos in this category yet.
              Be the first creator to upload something!
            </p>

            <Link to="/upload" className="hero-button">
              Upload Your Video →
            </Link>

          </div>
        )}

        {/* VIDEO GRID */}
        {!loading && !error && videos.length > 0 && (
          <div className="video-grid">

            {videos.map((video) => (
              <VideoCard
                key={video._id}
                video={video}
              />
            ))}

          </div>
        )}

      </section>

    </main>
  );
}

export default Home;
