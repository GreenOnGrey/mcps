# imap-mcp: our own read-only IMAP MCP server (FTR.NAB.CMN-0006 R20–R22).
# The tag of the image is IMAP_MCP_VERSION from config/versions.env.
FROM python:3.12-slim-trixie
ARG VERSION
WORKDIR /app
# Security fixes of the base image: a fixable HIGH blocks a release (images/publish.sh scans with Trivy).
RUN apt-get update && apt-get -y upgrade && apt-get install -y --only-upgrade zlib1g libzstd1 libc6 libc-bin libssl3t64 openssl openssl-provider-legacy && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY imap_core.py server.py test_imap_core.py test_server.py ./
RUN python -m unittest test_imap_core test_server && rm test_imap_core.py test_server.py
ENV PYTHONUNBUFFERED=1 HOME=/tmp
LABEL org.opencontainers.image.version="${VERSION}"
USER 10001
ENTRYPOINT ["python", "/app/server.py"]
