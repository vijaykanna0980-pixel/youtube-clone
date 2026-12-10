
import { Link } from "react-router-dom";
import { getMediaUrl } from "../services/videoService";

function VideoCard({ video }) {
    return (
        <Link
            to={`/watch/${video._id}`}
            className="video-card"
        >
            <div className="thumbnail-container">
                <img
                    src={
                        getMediaUrl(video.thumbnailUrl) ||
                        "https://placehold.co/640x360?text=Video"
                    }
                    alt={video.title}
                    className="video-thumbnail"
                />
            </div>

            <div className="video-card-details">
                <div className="channel-avatar">
                    {(video.uploaderName || "U")
                        .charAt(0).toUpperCase()}
                </div>

                <div className="video-card-text">
                    <h3>{video.title}</h3>

                    <p>{video.uploaderName}</p>

                    <p>
                        {video.views || 0} views
                        {" • "}
                        {new Date(video.createdAt)
                            .toLocaleDateString()}
                    </p>
                </div>
            </div>
        </Link>
    );
}

export default VideoCard;