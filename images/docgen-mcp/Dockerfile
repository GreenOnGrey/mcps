# docgen-mcp: the MCP server of documents (FTR.NAB.CHAT-0003 tech §2). The tag of the image is
# DOCGEN_MCP_VERSION from config/versions.env. Pandoc and fonts are the same packages
# as in the sandbox profile documents (the theme default on PT fonts; Montserrat is available for
# documents that name it — FTR.NAB.CHAT-0006).
#
# Dataviz (R26–R30): Node.js 24 and ECharts render charts server-side; librsvg is not
# needed, @resvg/resvg-js turns the SVG into PNG.
FROM node:24-trixie-slim AS dataviz
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY render_chart.mjs ./

FROM python:3.12-slim-trixie
ARG VERSION
RUN apt-get update && apt-get -y upgrade && apt-get install -y --no-install-recommends pandoc fontconfig \
      fonts-dejavu-core fonts-liberation2 fonts-paratype fonts-montserrat \
 && rm -rf /var/lib/apt/lists/* && fc-cache -f \
 && fc-list : family | grep -qi montserrat   # FTR.NAB.CHAT-0006 qa, MNT-01
COPY --from=dataviz /usr/local/bin/node /usr/local/bin/node
COPY --from=dataviz /app/node_modules /app/node_modules
COPY --from=dataviz /app/render_chart.mjs /app/render_chart.mjs
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir --require-hashes --no-deps -r requirements.txt
COPY docgen ./docgen
COPY tests ./tests
# Pandoc samples of the theme default and unit tests at the build; tests do not reach the image.
RUN python -m docgen.theme.make_reference /app/theme \
 && DOCGEN_REFERENCE_DIR=/app/theme python -m unittest discover -s tests && rm -rf tests
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 HOME=/tmp DOCGEN_WORK_DIR=/tmp/docgen DOCGEN_REFERENCE_DIR=/app/theme \
    DOCGEN_NODE=node DOCGEN_NODE_TIMEOUT_SECONDS=60
LABEL org.opencontainers.image.version="${VERSION}"
USER 10001
ENTRYPOINT ["python", "-m", "docgen.server"]
