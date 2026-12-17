
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";
import VideoCard from "../components/VideoCard";

const API_URL = `${API_ORIGIN}/api/videos`;

function Search() {
  const [query, setQuery] = useState("");
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const [searchParams, setSearchParams] = useSearchParams();
  const urlQuery = searchParams.get("q") || "";

  useEffect(() => {
    setQuery(urlQuery);
    if (!urlQuery.trim()) {
      setVideos([]);
      setSearched(false);
      setError("");
      return undefined;
    }

    let active = true;
    const search = async () => {
      try {
        setLoading(true);
        setError("");
        setSearched(true);

        const response = await apiFetch(
          `${API_URL}/search?q=${encodeURIComponent(urlQuery.trim())}`
        );

        if (!response.ok) {
          throw new Error("Search failed. Please try again.");
        }

        const data = await response.json();
        if (active) {
          setVideos(data.videos || []);
        }
      } catch (err) {
        if (active) {
          setError(err.message || "Search failed. Please try again.");
          setVideos([]);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    search();
    return () => {
      active = false;
    };
  }, [urlQuery]);

  const handleSearch = (event) => {
    event.preventDefault();
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      setVideos([]);
      setSearched(false);
      setError("Please enter a search keyword.");
      return;
    }
    setSearchParams({ q: trimmedQuery });
  };

  return (
    <div className="search-page">

      <div className="search-header">
        <h1>Search Videos</h1>
        <p>Discover videos you want to watch.</p>
      </div>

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

      {error && <p className="search-error">{error}</p>}

      {videos.length > 0 && (
        <>
          <h2 className="result-heading">
            Search Results ({videos.length})
          </h2>

          <div className="video-grid">
            {videos.map((video) => <VideoCard key={video._id} video={video} />)}
          </div>
        </>
      )}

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
