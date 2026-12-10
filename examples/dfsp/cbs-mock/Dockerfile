FROM mojaloop/ml-testing-toolkit:latest
USER root
# The upstream testing-toolkit image ships with known vulnerabilities that fail the CI image scan
# (--fail-on critical). Patch them here:
#  - apk upgrade: OS packages (e.g. zlib)
#  - cross-spawn: replace the bundled 7.0.x with a fixed release (7.1.1+ fixes the Critical and High advisories)
# Remove this block once the base image no longer ships the vulnerable versions.
RUN apk upgrade --no-cache && \
    cd /tmp && npm pack cross-spawn@7.1.2 && \
    rm -rf /opt/app/node_modules/cross-spawn && \
    mkdir -p /opt/app/node_modules/cross-spawn && \
    tar -xzf cross-spawn-7.1.2.tgz -C /opt/app/node_modules/cross-spawn --strip-components=1 && \
    rm cross-spawn-7.1.2.tgz
USER ml-user
COPY spec_files /opt/app/spec_files
