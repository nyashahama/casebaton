# Build from the repository root: docker compose -f deploy/compose.yaml build
# Two images come out: `staff` (the web service) and `setup` (migrations and provisioning).

FROM node:24-bookworm-slim AS web
WORKDIR /src
COPY staffweb/package.json staffweb/package-lock.json staffweb/
COPY workspace/package.json workspace/package-lock.json workspace/
RUN npm --prefix staffweb ci --ignore-scripts --no-audit --no-fund && \
    npm --prefix workspace ci --ignore-scripts --no-audit --no-fund
COPY staffweb staffweb
COPY workspace workspace
COPY site site
RUN npm --prefix staffweb run build && \
    CASEBATON_LIVE=1 npm --prefix workspace run build -- --base /workspace/ --outDir ../staffweb/dist/workspace --emptyOutDir

FROM golang:1.26.11-bookworm AS go
WORKDIR /src
ENV GOTOOLCHAIN=local GOWORK=off CGO_ENABLED=0
COPY go.mod go.sum ./
RUN go mod download && go mod verify
COPY . .
COPY --from=web /src/staffweb/dist staffweb/dist
ARG REVISION=unknown
RUN go build -mod=readonly -trimpath -buildvcs=false -ldflags="-X main.revision=${REVISION}" \
        -o /out/casebaton-migrate ./cmd/casebaton-migrate && \
    go build -tags staffui -mod=readonly -trimpath -buildvcs=false -o /out/casebaton-staff ./cmd/casebaton-staff

# The setup image has psql for the runtime grants.
FROM postgres:18-bookworm AS setup
COPY --from=go /out/casebaton-migrate /usr/local/bin/
COPY db/grant_runtime.sql db/set_site_controls.sql /opt/casebaton/db/
COPY deploy/setup.sh /usr/local/bin/casebaton-setup
ENTRYPOINT ["casebaton-setup"]

FROM gcr.io/distroless/static-debian12 AS staff
COPY --from=go /out/casebaton-staff /usr/local/bin/
ENTRYPOINT ["/usr/local/bin/casebaton-staff"]
