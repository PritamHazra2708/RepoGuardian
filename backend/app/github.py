"""GitHub repository lookup and bounded source snapshot helpers."""

import os
import re
from io import BytesIO
from urllib.parse import quote, unquote, urlsplit
from zipfile import BadZipFile, ZipFile

import httpx

GITHUB_API = "https://api.github.com"
GITHUB_API_VERSION = "2022-11-28"
MAX_ARCHIVE_BYTES = 35 * 1024 * 1024
MAX_SOURCE_FILES = 220
MAX_FILE_BYTES = 2 * 1024 * 1024
MAX_FILE_CHARS = 24_000
MAX_MANIFEST_CHARS = 1_500_000
MAX_TOTAL_SOURCE_CHARS = 2_000_000

TEXT_EXTENSIONS = {
    ".c", ".cc", ".cpp", ".cs", ".css", ".csv", ".dart", ".go", ".h",
    ".hpp", ".html", ".java", ".js", ".jsx", ".kt", ".md", ".mdx",
    ".mjs", ".cjs", ".php", ".prisma", ".properties", ".ps1", ".py",
    ".rb", ".rs", ".scss", ".sh", ".sql", ".svelte", ".toml", ".ts",
    ".tsx", ".txt", ".vue", ".xml", ".yaml", ".yml", ".json", ".jsonc",
    ".ini", ".cfg", ".conf", ".gradle", ".lock", ".mod", ".sum", ".bat",
}
TEXT_FILENAMES = {
    "dockerfile", "makefile", "procfile", "readme", "license", "licence",
    "gemfile", "rakefile", "justfile", ".gitignore", ".dockerignore",
    ".npmrc", ".nvmrc", ".python-version", "requirements.txt",
}
IGNORED_DIRS = {
    ".git", ".next", ".nuxt", ".venv", "venv", "node_modules", "vendor",
    "dist", "build", "coverage", "__pycache__", "target", "out", ".cache",
}


class RepositoryUrlError(ValueError):
    """The submitted URL is not a GitHub repository URL we support."""


class GitHubRepositoryError(Exception):
    """A GitHub API failure with a suitable HTTP status for our API response."""

    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def parse_repository_url(repository_url: str) -> tuple[str, str]:
    """Return owner and repository name after validating a GitHub HTTPS URL."""
    try:
        parsed = urlsplit(repository_url.strip())
        port = parsed.port
    except ValueError as exc:
        raise RepositoryUrlError("Enter a valid GitHub repository URL.") from exc

    if (
        parsed.scheme != "https"
        or parsed.hostname not in {"github.com", "www.github.com"}
        or parsed.username is not None
        or parsed.password is not None
        or port is not None
        or parsed.query
        or parsed.fragment
    ):
        raise RepositoryUrlError(
            "Enter an HTTPS repository URL from github.com, such as "
            "https://github.com/owner/repository."
        )

    parts = parsed.path.strip("/").split("/")
    if len(parts) != 2:
        raise RepositoryUrlError(
            "Enter the repository URL only, without a branch or file path."
        )

    owner, repository = (unquote(part) for part in parts)
    if repository.endswith(".git"):
        repository = repository[:-4]

    name_pattern = re.compile(r"^[A-Za-z0-9_.-]+$")
    if (
        not owner
        or not repository
        or not name_pattern.fullmatch(owner)
        or not name_pattern.fullmatch(repository)
        or owner in {".", ".."}
        or repository in {".", ".."}
    ):
        raise RepositoryUrlError("The GitHub owner or repository name is invalid.")

    return owner, repository


def _headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "RepoGuardian",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
    }
    token = os.getenv("GITHUB_TOKEN")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    return headers


def _github_error(response: httpx.Response) -> GitHubRepositoryError:
    if response.status_code == 404:
        return GitHubRepositoryError(
            404, "Repository not found, or the configured token cannot access it."
        )
    if response.status_code == 401:
        return GitHubRepositoryError(
            502, "GitHub rejected the configured token. Check GITHUB_TOKEN."
        )
    rate_limit_reached = (
        response.headers.get("X-RateLimit-Remaining") == "0"
        or "rate limit" in response.text.casefold()
    )
    if response.status_code in {403, 429} and rate_limit_reached:
        return GitHubRepositoryError(
            429,
            "GitHub API rate limit reached. Try again later or configure GITHUB_TOKEN.",
        )
    if response.status_code == 403:
        return GitHubRepositoryError(
            403,
            "GitHub denied access. For a private repository, configure a token with access.",
        )
    if response.status_code >= 500:
        return GitHubRepositoryError(502, "The GitHub API is temporarily unavailable.")
    if response.status_code == 413:
        return GitHubRepositoryError(413, "The repository archive is too large to inspect.")
    return GitHubRepositoryError(502, "GitHub returned an unexpected API response.")


async def _get_json(client: httpx.AsyncClient, url: str) -> dict:
    try:
        response = await client.get(url)
    except httpx.TimeoutException as exc:
        raise GitHubRepositoryError(504, "GitHub did not respond in time.") from exc
    except httpx.RequestError as exc:
        raise GitHubRepositoryError(502, "Could not connect to the GitHub API.") from exc

    if not response.is_success:
        raise _github_error(response)
    try:
        payload = response.json()
    except ValueError as exc:
        raise GitHubRepositoryError(502, "GitHub returned invalid JSON.") from exc
    if not isinstance(payload, dict):
        raise GitHubRepositoryError(502, "GitHub returned an unexpected API response.")
    return payload


async def _get_archive(client: httpx.AsyncClient, url: str) -> bytes:
    archive = bytearray()
    try:
        async with client.stream("GET", url, follow_redirects=True) as response:
            if not response.is_success:
                raise _github_error(response)
            if response.url.host not in {"api.github.com", "codeload.github.com"}:
                raise GitHubRepositoryError(502, "GitHub returned an unexpected archive host.")
            async for chunk in response.aiter_bytes():
                archive.extend(chunk)
                if len(archive) > MAX_ARCHIVE_BYTES:
                    raise GitHubRepositoryError(
                        413,
                        "Repository archive exceeds the 35 MB inspection limit.",
                    )
    except httpx.TimeoutException as exc:
        raise GitHubRepositoryError(504, "GitHub archive download timed out.") from exc
    except httpx.RequestError as exc:
        raise GitHubRepositoryError(502, "Could not download the GitHub repository archive.") from exc
    return bytes(archive)


def _is_safe_text_file(path: str) -> bool:
    normalized = path.replace("\\", "/")
    parts = normalized.split("/")
    lowered_parts = [part.casefold() for part in parts]
    if any(part in IGNORED_DIRS for part in lowered_parts[:-1]):
        return False

    filename = lowered_parts[-1]
    if filename.startswith(".env") and filename not in {".env.example", ".env.sample"}:
        return False
    if filename.endswith((".pem", ".key", ".p12", ".pfx", ".jks")):
        return False
    if filename in {"id_rsa", "id_ed25519", "credentials.json", "service-account.json"}:
        return False
    return filename in TEXT_FILENAMES or any(
        filename.endswith(extension) for extension in TEXT_EXTENSIONS
    )


def _source_priority(path: str) -> tuple[int, int, str]:
    parts = path.casefold().split("/")
    name = parts[-1]
    if name.startswith("readme") or name in {"license", "licence"}:
        return (0, len(parts), path)
    if name in {
        "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock",
        "requirements.txt", "pyproject.toml", "pipfile", "pipfile.lock",
        "poetry.lock", "cargo.toml", "cargo.lock", "go.mod", "go.sum",
        "pom.xml", "build.gradle", "composer.json", "composer.lock",
    }:
        return (1, len(parts), path)
    if any(part in {"test", "tests", "__tests__", "spec", "specs"} for part in parts):
        return (2, len(parts), path)
    if any(part in {"src", "server", "client", "app", "api", "lib"} for part in parts):
        return (3, len(parts), path)
    return (4, len(parts), path)


def _extract_source_files(archive_bytes: bytes) -> tuple[list[dict], bool]:
    try:
        archive = ZipFile(BytesIO(archive_bytes))
    except BadZipFile as exc:
        raise GitHubRepositoryError(502, "GitHub returned an invalid source archive.") from exc

    with archive:
        candidates = []
        truncated = False
        for info in archive.infolist():
            if info.is_dir():
                continue
            parts = info.filename.split("/", 1)
            if len(parts) != 2:
                continue
            path = parts[1]
            if path and _is_safe_text_file(path):
                if info.file_size > MAX_FILE_BYTES:
                    truncated = True
                    continue
                candidates.append((path, info))

        candidates.sort(key=lambda item: _source_priority(item[0]))
        files = []
        used_chars = 0
        truncated = truncated or len(candidates) > MAX_SOURCE_FILES
        for path, info in candidates[:MAX_SOURCE_FILES]:
            if used_chars >= MAX_TOTAL_SOURCE_CHARS:
                truncated = True
                break
            try:
                content_bytes = archive.read(info)
            except (BadZipFile, OSError, RuntimeError):
                truncated = True
                continue
            if b"\x00" in content_bytes[:8192]:
                continue
            content = content_bytes.decode("utf-8", errors="replace")
            filename = path.rsplit("/", 1)[-1].casefold()
            is_manifest = filename in {
                "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "pipfile.lock",
                "poetry.lock", "cargo.lock", "composer.lock", "go.sum",
            }
            file_limit = MAX_MANIFEST_CHARS if is_manifest else MAX_FILE_CHARS
            if len(content) > file_limit:
                content = content[:file_limit]
                truncated = True
            remaining = MAX_TOTAL_SOURCE_CHARS - used_chars
            if len(content) > remaining:
                content = content[:remaining]
                truncated = True
            files.append({"path": path, "content": content})
            used_chars += len(content)
    return files, truncated


async def inspect_github_repository(repository_url: str, include_source: bool = False) -> dict:
    """Fetch metadata and the default branch tree, optionally including bounded source text."""
    owner, repository = parse_repository_url(repository_url)
    repository_api_url = (
        f"{GITHUB_API}/repos/{quote(owner, safe='')}/{quote(repository, safe='')}"
    )

    timeout = httpx.Timeout(45.0, connect=10.0)
    async with httpx.AsyncClient(timeout=timeout, headers=_headers()) as client:
        metadata = await _get_json(client, repository_api_url)
        default_branch = metadata.get("default_branch")
        if not isinstance(default_branch, str) or not default_branch:
            raise GitHubRepositoryError(502, "GitHub did not provide a default branch.")

        branch_url = f"{repository_api_url}/branches/{quote(default_branch, safe='')}"
        branch = await _get_json(client, branch_url)
        try:
            commit_sha = branch["commit"]["sha"]
            tree_sha = branch["commit"]["commit"]["tree"]["sha"]
        except (KeyError, TypeError) as exc:
            raise GitHubRepositoryError(
                502, "GitHub returned incomplete default branch information."
            ) from exc

        tree_url = f"{repository_api_url}/git/trees/{quote(tree_sha, safe='')}"
        tree = await _get_json(client, tree_url + "?recursive=1")
        archive_bytes = b""
        if include_source:
            archive_url = (
                f"{repository_api_url}/zipball/{quote(default_branch, safe='')}"
            )
            archive_bytes = await _get_archive(client, archive_url)

    entries = tree.get("tree")
    if not isinstance(entries, list):
        raise GitHubRepositoryError(502, "GitHub returned an invalid repository tree.")

    structure = [
        {
            "path": entry["path"],
            "type": entry["type"],
            "size": entry.get("size"),
            "sha": entry.get("sha"),
        }
        for entry in entries
        if isinstance(entry, dict)
        and isinstance(entry.get("path"), str)
        and isinstance(entry.get("type"), str)
    ]
    file_count = sum(item["type"] == "blob" for item in structure)
    directory_count = sum(item["type"] == "tree" for item in structure)

    license_info = metadata.get("license")
    if isinstance(license_info, dict):
        license_info = {
            "key": license_info.get("key"),
            "name": license_info.get("name"),
            "spdx_id": license_info.get("spdx_id"),
        }

    result = {
        "repository": {
            "id": metadata.get("id"),
            "name": metadata.get("name"),
            "full_name": metadata.get("full_name"),
            "description": metadata.get("description"),
            "url": metadata.get("html_url"),
            "visibility": metadata.get("visibility"),
            "default_branch": default_branch,
            "language": metadata.get("language"),
            "topics": metadata.get("topics", []),
            "stars": metadata.get("stargazers_count"),
            "forks": metadata.get("forks_count"),
            "license": license_info,
        },
        "revision": {"commit_sha": commit_sha, "tree_sha": tree.get("sha", tree_sha)},
        "structure": structure,
        "summary": {
            "file_count": file_count,
            "directory_count": directory_count,
            "truncated": bool(tree.get("truncated", False)),
        },
    }

    if include_source:
        source_files, source_truncated = _extract_source_files(archive_bytes)
        result["files"] = source_files
        result["summary"]["source_file_count"] = len(source_files)
        result["summary"]["source_truncated"] = source_truncated
    return result
