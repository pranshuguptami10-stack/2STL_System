# syntax=docker/dockerfile:1

ARG PYTHON_BASE=python:3.11-slim-bookworm

FROM ${PYTHON_BASE} AS python-deps
ENV VIRTUAL_ENV=/opt/venv
RUN python -m venv "${VIRTUAL_ENV}"
ENV PATH="${VIRTUAL_ENV}/bin:${PATH}"
WORKDIR /build
COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

# Download the official Linux x64 release and verify Blender's published hash.
FROM ${PYTHON_BASE} AS blender-build
ARG TARGETARCH
ARG BLENDER_VERSION=4.5.17
RUN set -eux; \
    test "${TARGETARCH:-amd64}" = "amd64" || { echo "Official Blender archive configured for linux/amd64 only" >&2; exit 1; }; \
    apt-get update; \
    apt-get install -y --no-install-recommends ca-certificates curl xz-utils; \
    rm -rf /var/lib/apt/lists/*; \
    archive="blender-${BLENDER_VERSION}-linux-x64.tar.xz"; \
    base="https://download.blender.org/release/Blender4.5"; \
    curl --fail --location --retry 3 --retry-all-errors --output "/tmp/${archive}" "${base}/${archive}"; \
    curl --fail --location --retry 3 --retry-all-errors --output "/tmp/blender-${BLENDER_VERSION}.sha256" "${base}/blender-${BLENDER_VERSION}.sha256"; \
    grep "${archive}" "/tmp/blender-${BLENDER_VERSION}.sha256" > /tmp/blender.sha256; \
    cd /tmp && sha256sum --check blender.sha256; \
    mkdir -p /opt/blender; \
    tar -xJf "/tmp/${archive}" --strip-components=1 -C /opt/blender; \
    rm -f "/tmp/${archive}" "/tmp/blender-${BLENDER_VERSION}.sha256" /tmp/blender.sha256

FROM ${PYTHON_BASE} AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:/opt/blender:${PATH}" \
    HOME=/home/meshworker

# Blender's headless build needs shared libraries but no display server.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ca-certificates \
        libegl1 \
        libfontconfig1 \
        libfreetype6 \
        libgl1 \
        libgomp1 \
        libglu1-mesa \
        libopenal1 \
        libosmesa6 \
        libsm6 \
        libtbb12 \
        libwayland-client0 \
        libdbus-1-3 \
        libx11-6 \
        libxcursor1 \
        libxfixes3 \
        libxi6 \
        libxinerama1 \
        libxkbcommon0 \
        libxrender1 \
        libxrandr2 \
        libxkbcommon-x11-0 \
        libxxf86vm1 \
        libdecor-0-0 \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system --gid 10001 meshworker \
    && useradd --system --uid 10001 --gid meshworker --create-home --home-dir /home/meshworker meshworker \
    && mkdir -p /app/scripts /tmp/mesh-worker \
    && chown -R meshworker:meshworker /app /tmp/mesh-worker /home/meshworker

COPY --from=python-deps /opt/venv /opt/venv
COPY --from=blender-build /opt/blender /opt/blender
WORKDIR /app
COPY --chown=meshworker:meshworker main.py processor.py blender_export.py storage.py observability.py ./
COPY --chown=meshworker:meshworker scripts/verify_stl.py ./scripts/verify_stl.py

USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=2s --start-period=5s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=1).read()" || exit 1
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
