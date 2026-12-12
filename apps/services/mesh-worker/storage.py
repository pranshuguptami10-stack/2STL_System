"""S3-compatible artifact uploads with consistent download metadata."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Mapping, Protocol

import boto3
from botocore.config import Config


class S3ClientProtocol(Protocol):
    def upload_file(
        self,
        Filename: str,
        Bucket: str,
        Key: str,
        ExtraArgs: dict[str, str],
    ) -> None: ...

ARTIFACT_CONTENT_TYPES = {
    ".glb": "model/gltf-binary",
    ".obj": "application/octet-stream",
    ".fbx": "application/octet-stream",
    ".stl": "model/stl",
}


def create_s3_client() -> S3ClientProtocol:
    """Create an S3 client using AWS credentials or the standard credential chain."""
    region = os.environ.get("S3_REGION") or os.environ.get("AWS_REGION") or "us-east-1"
    endpoint = os.environ.get("S3_ENDPOINT")
    access_key = os.environ.get("S3_ACCESS_KEY_ID") or os.environ.get("AWS_ACCESS_KEY_ID")
    secret_key = os.environ.get("S3_SECRET_ACCESS_KEY") or os.environ.get("AWS_SECRET_ACCESS_KEY")
    session_token = os.environ.get("AWS_SESSION_TOKEN")

    if bool(access_key) != bool(secret_key):
        raise ValueError("Set both S3/AWS access key variables, or use the AWS credential provider chain.")

    options: dict[str, object] = {"region_name": region}
    path_style = os.environ.get("S3_FORCE_PATH_STYLE", "false").strip().lower() == "true"
    options["config"] = Config(s3={"addressing_style": "path" if path_style else "virtual"})
    if endpoint:
        options["endpoint_url"] = endpoint
    if access_key and secret_key:
        options["aws_access_key_id"] = access_key
        options["aws_secret_access_key"] = secret_key
    if session_token:
        options["aws_session_token"] = session_token
    return boto3.client("s3", **options)  # type: ignore[return-value]


def upload_artifact(
    file_path: str | os.PathLike[str],
    object_key: str,
    *,
    bucket: str | None = None,
    client: S3ClientProtocol | None = None,
) -> str:
    """Upload a supported mesh artifact with MIME and attachment metadata.

    The response is the ``s3://`` URI. Callers can turn the object key into a
    presigned or public HTTPS URL using their deployment's access policy.
    """
    path = Path(file_path)
    extension = path.suffix.lower()
    content_type = ARTIFACT_CONTENT_TYPES.get(extension)
    if content_type is None:
        supported = ", ".join(sorted(ARTIFACT_CONTENT_TYPES))
        raise ValueError(f"Unsupported artifact extension {extension!r}; expected one of {supported}.")
    if not path.is_file():
        raise FileNotFoundError(f"Artifact file does not exist: {path}")
    if not object_key or object_key.endswith("/") or ".." in object_key.split("/"):
        raise ValueError("A safe S3 object key is required.")
    if Path(object_key).suffix.lower() != extension:
        raise ValueError(f"S3 object key extension must match the artifact extension {extension!r}.")

    target_bucket = bucket or os.environ.get("S3_BUCKET")
    if not target_bucket:
        raise ValueError("S3_BUCKET is required to upload mesh artifacts.")

    s3 = client or create_s3_client()
    s3.upload_file(
        str(path),
        target_bucket,
        object_key,
        ExtraArgs={
            "ContentType": content_type,
            "ContentDisposition": f'attachment; filename="model{extension}"',
        },
    )
    return f"s3://{target_bucket}/{object_key}"


def upload_artifacts(
    artifacts: Mapping[str, str | os.PathLike[str]],
    object_prefix: str,
    *,
    bucket: str | None = None,
    client: S3ClientProtocol | None = None,
) -> dict[str, str]:
    """Upload a set of output files under ``object_prefix``.

    Mapping keys are file extensions (for example ``".glb"`` and ``".stl"``).
    Each result maps the normalized extension to its S3 URI.
    """
    prefix = object_prefix.strip("/")
    if not prefix or ".." in prefix.split("/"):
        raise ValueError("A safe S3 object prefix is required.")

    uploaded: dict[str, str] = {}
    for raw_extension, path in artifacts.items():
        extension = raw_extension.lower()
        if not extension.startswith("."):
            extension = f".{extension}"
        source_extension = Path(path).suffix.lower()
        if extension != source_extension:
            raise ValueError(f"Artifact key {raw_extension!r} does not match file extension {source_extension!r}.")
        uploaded[extension] = upload_artifact(
            path,
            f"{prefix}/model{extension}",
            bucket=bucket,
            client=client,
        )
    return uploaded
