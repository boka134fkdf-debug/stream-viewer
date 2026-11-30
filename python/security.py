import os

from cryptography.fernet import Fernet, InvalidToken

STREAM_URL_ENCRYPTION_KEY = os.environ.get("STREAM_URL_ENCRYPTION_KEY", "G6fG1E2mIZN3gfDLJsI5CLuunypFxNVj2nP5QZ-7Hw8=")

_fernet = Fernet(STREAM_URL_ENCRYPTION_KEY.encode())


def encrypt_url(url: str) -> str:
    return _fernet.encrypt(url.encode()).decode()


def decrypt_url(token: str) -> str | None:
    try:
        return _fernet.decrypt(token.encode()).decode()
    except InvalidToken:
        return None



from urllib.parse import urlparse
import re

def extract_video_name(url_or_name: str) -> str:
    """Helper function to cleanly extract and normalize a video identifier/name."""
    url_or_name = url_or_name.strip().lower()
    
    # If it's a full URL, extract the video segment
    if url_or_name.startswith(("http://", "https://")):
        path = urlparse(url_or_name).path
        segments = [s for s in path.split("/") if s]
        if segments:
            # Take the last segment of the URL path
            url_or_name = segments[-1]
            
    # Clean file extensions if present (e.g., .mp4, .mkv)
    url_or_name = re.sub(r'\.(mp4|mkv|avi|mov|flv|webm)$', '', url_or_name)
    
    # Standardize whitespace and hyphens
    url_or_name = re.sub(r'[\s_]+', '-', url_or_name)
    
    return url_or_name


def is_video_duplicate(new_video: str, existing_videos: list[str]) -> bool:
    """
    Safely checks if a video name or URL is a duplicate against an existing list.
    
    :param new_video: The new video URL or name to check.
    :param existing_videos: List of existing video URLs or names.
    :return: True if duplicate, False otherwise.
    """
    if not new_video or not isinstance(new_video, str):
        return False

    target_name = extract_video_name(new_video)
    
    # Fast set lookup on normalized names
    normalized_existing = {
        extract_video_name(vid) for vid in existing_videos if isinstance(vid, str)
    }
    
    return target_name in normalized_existing