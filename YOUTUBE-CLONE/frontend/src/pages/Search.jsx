
import { useState } from "react";
import { Link } from "react-router-dom";

const API_URL = "http://localhost:5000/api/videos";

function Search() {
  const [query, setQuery] = useState("");
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");

  const handleSearch = async (e) => {
    e.preventDefault();

    if (!query.trim()) {
      setVideos([]);
      setSearched(false);
      setError("Please enter a search keyword.");
      return;
    }

    try {
      setLoading(true);
      setError("");
      setSearched(true);

      const response = await fetch(
        `${API_URL}/search?q=${encodeURIComponent(query.trim())}`
      );

      if (!response.ok) {
        throw new Error("Search failed. Please try again.");
      }

      const data = await response.json();

      setVideos(data.videos || []);

    } catch (err) {
      setError(err.message);
      setVideos([]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="search-page">

      <div className="search-header">
        <h1>Search Videos</h1>
        <p>Discover videos you want to watch.</p>
      </div>

      {/* Search Form */}
      <form className="search-form" onSubmit={handleSearch}>

        <input
          type="text"
          placeholder="Search videos, creators or topics..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />

        <button type="submit" disabled={loading}>
          {loading ? "Searching..." : "Search"}
        </button>

      </form>

      {/* Error */}
      {error && <p className="search-error">{error}</p>}

      {/* Search Results */}
      {videos.length > 0 && (
        <>
          <h2 className="result-heading">
            Search Results ({videos.length})
          </h2>

          <div className="video-grid">

            {videos.map((video) => (
              <Link
                to={`/watch/${video._id}`}
                className="video-card"
                key={video._id}
              >

                <img
                  src={
                    video.thumbnailUrl
                      ? `http://localhost:5000${video.thumbnailUrl}`
                      : "https://placehold.co/640x360?text=Video"
                  }
                  alt={video.title}
                  className="video-thumbnail"
                />

                <div className="video-info">
                  <h3>{video.title}</h3>
                  <p>{video.uploaderName || "Unknown creator"}</p>
                  <p>{video.views || 0} views</p>
                  <p>{video.category || "Other"}</p>
                </div>

              </Link>
            ))}

          </div>
        </>
      )}

      {/* Empty Results */}
      {!loading && searched && videos.length === 0 && !error && (
        <div className="no-results">
          <h2>No videos found</h2>
          <p>Try another search keyword.</p>
        </div>
      )}

    </div>
  );
}

export default Search;
