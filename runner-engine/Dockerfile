FROM ubuntu:24.04
ARG RUNNER_VERSION=2.339.0
SHELL ["/bin/bash","-euo","pipefail","-c"]
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl git jq libicu74 libssl3 libkrb5-3 zlib1g libgcc-s1 libstdc++6 procps && rm -rf /var/lib/apt/lists/*
RUN useradd --create-home --uid 1001 runner
WORKDIR /opt/actions-runner-base
RUN set -euo pipefail; RELEASE_JSON="$(curl -fsSL "https://api.github.com/repos/actions/runner/releases/tags/v${RUNNER_VERSION}")"; ASSET_NAME="actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"; ASSET_URL="$(printf '%s' "$RELEASE_JSON" | jq -er --arg name "$ASSET_NAME" '.assets[] | select(.name == $name) | .browser_download_url')"; ASSET_DIGEST="$(printf '%s' "$RELEASE_JSON" | jq -er --arg name "$ASSET_NAME" '.assets[] | select(.name == $name) | .digest')"; test "${ASSET_DIGEST#sha256:}" != "$ASSET_DIGEST"; curl -fsSLo runner.tar.gz "$ASSET_URL"; echo "${ASSET_DIGEST#sha256:}  runner.tar.gz" | sha256sum -c -; tar xzf runner.tar.gz; rm runner.tar.gz; ./bin/installdependencies.sh
COPY runner-entrypoint.sh /usr/local/bin/kit-runner-register
RUN chmod 0555 /usr/local/bin/kit-runner-register && chown -R runner:runner /opt/actions-runner-base
ENV HOME=/home/runner
USER 1001:1001
CMD ["sleep","infinity"]
