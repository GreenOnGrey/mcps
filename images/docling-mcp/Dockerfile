# docling-mcp in remote mode on top of docling-serve (FTR.NAB.CMN-0006 tech §2.7).
# The version of the package is DOCLING_MCP_VERSION from config/versions.env, also the tag of the image.
FROM python:3.12-slim-trixie
ARG VERSION
# Security fixes of the base image: a fixable HIGH blocks a release (images/publish.sh scans with Trivy).
RUN apt-get update && apt-get -y upgrade && apt-get install -y --only-upgrade zlib1g libzstd1 libc6 libc-bin libssl3t64 openssl openssl-provider-legacy && rm -rf /var/lib/apt/lists/*
RUN test -n "$VERSION" && pip install --no-cache-dir "docling-mcp==${VERSION}"
# OCR languages: docling-mcp 3.5.1 passes ocr_lang from DOCLING_MCP_OCR_LANG itself.
USER 10001
ENTRYPOINT ["docling-mcp-server"]
