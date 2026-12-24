# doc-convert: LibreOffice and Chromium without a network (FTR.NAB.CHAT-0003 tech §3):
# the official Gotenberg with the sidecar legacy (DOC/XLS/PPT/ODF → OOXML on the same
# LibreOffice). The tag of the image is DOC_CONVERT_VERSION, the version of Gotenberg is
# GOTENBERG_IMAGE from config/versions.env, the version of lok is pinned below.
ARG GOTENBERG_IMAGE=gotenberg/gotenberg:9.9.0

# lok converts documents with LibreOfficeKit; Gotenberg ships it as a prebuilt release
# binary. The one in the base image is built with an older Go whose stdlib and x/net
# have fixable HIGH CVEs (stdlib fixed in Go 1.27.5), and the release has no newer build
# yet: the same source is rebuilt here with the current Go and x/net against the
# LibreOfficeKit headers of Debian 13 — the LibreOffice the final image runs. The
# headers come from the package, unpacked, so the stage stays small. Drop the stage when
# a release of lok uses fixed dependencies.
ARG LOK_VERSION=v0.0.7
FROM golang:1.27.5-trixie AS lok
ARG LOK_VERSION
RUN apt-get update \
 && apt-get install -y --no-install-recommends dpkg \
 && cd /tmp && apt-get download libreofficekit-dev \
 && dpkg -x ./*.deb /tmp/lok \
 && mkdir -p /tmp/lokbuild && cd /tmp/lokbuild && go mod init lokbuild \
 && go get "github.com/gotenberg/lok@${LOK_VERSION}" \
 && go get golang.org/x/net@v0.64.0 \
 && CGO_ENABLED=1 CGO_CFLAGS="-I/tmp/lok/usr/include" go build -o /go/bin/lok github.com/gotenberg/lok/cmd/lok \
 && rm -rf /var/lib/apt/lists/* /tmp/*.deb

FROM ${GOTENBERG_IMAGE}
ARG VERSION
USER root
# The file is ours: a binary of the same version, built with the current Go (see above).
COPY --from=lok /go/bin/lok /usr/bin/lok
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends python3 \
      fonts-paratype fonts-montserrat \
 && rm -rf /var/lib/apt/lists/* && fc-cache -f \
 && fc-list : family | grep -qi montserrat   # FTR.NAB.CHAT-0006 qa, MNT-02
COPY legacy.py registrymodifications.xcu /opt/doc-convert/
LABEL org.opencontainers.image.version="${VERSION}"
USER gotenberg
