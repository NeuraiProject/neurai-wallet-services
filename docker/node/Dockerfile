# ── Stage 1: Build ─────────────────────────────────────────────────────────
FROM debian:12 AS builder

ARG DEBIAN_FRONTEND=noninteractive
# Branch (or tag) of github.com/NeuraiProject/Neurai to build. Its latest
# commit is used; the testnet compose sets it from NODE_BRANCH.
ARG BRANCH=release-0.9.0-Positronic-Beta

RUN apt-get update && apt-get install -y --no-install-recommends \
    autoconf \
    automake \
    autotools-dev \
    binutils \
    bison \
    bsdmainutils \
    build-essential \
    ca-certificates \
    cmake \
    curl \
    git \
    gnupg \
    libffi-dev \
    libfontconfig1 \
    libfreetype6 \
    libssl-dev \
    libtool \
    libxcb-cursor0 \
    libxcb-icccm4 \
    libxcb-image0 \
    libxcb-keysyms1 \
    libxcb-randr0 \
    libxcb-render-util0 \
    libxcb-shape0 \
    libxcb-sync1 \
    libxcb-xfixes0 \
    libxcb-xkb1 \
    libxkbcommon0 \
    libxkbcommon-x11-0 \
    meson \
    ninja-build \
    pkg-config \
    python3 \
    unzip \
    wget \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /root

# ADD asks GitHub for the tip of BRANCH on every build, so new commits rebuild
# the node from here on. Docker caches a "git clone" by its command text: it
# would keep serving whatever the branch pointed to the first time.
ADD --keep-git-dir=true https://github.com/NeuraiProject/Neurai.git#${BRANCH} /root/Neurai

RUN git -C Neurai rev-parse HEAD > /root/neurai-source-commit \
 && echo "Building Neurai ${BRANCH} at $(cat /root/neurai-source-commit)"

WORKDIR /root/Neurai/depends

# NO_QT=1 — skip building Qt and its transitive deps in depends/. Saves
# ~30-50 min off the build. ZMQ is still built by depends/ as usual and
# linked statically into neuraid.
# FALLBACK_DOWNLOAD_PATH — depends tries each package's own URL first and uses
# this mirror only when that fails; every file is still checked against the
# sha256 pinned in depends/packages. Needed in practice for ccache-3.3.4, whose
# only source (samba.org) has been unreachable and aborted the build.
RUN make HOST=x86_64-pc-linux-gnu NO_QT=1 \
      FALLBACK_DOWNLOAD_PATH=https://bitcoincore.org/depends-sources \
      -j$(nproc)

WORKDIR /root/Neurai

RUN contrib/install_db4.sh ../

ENV BDB_PREFIX=/root/db4

# Positronic sources carry the Seldon v1 verifier, a Rust library linked into
# neuraid: it adds getseldonstate, and a network that schedules Seldon needs it.
# The node's own script pins the toolchain version, which must be the one copied
# here. Older sources have no such script and are built without the verifier.
COPY --from=rust:1.97.0-slim /usr/local/cargo /usr/local/cargo
COPY --from=rust:1.97.0-slim /usr/local/rustup /usr/local/rustup
ENV CARGO_HOME=/usr/local/cargo \
    RUSTUP_HOME=/usr/local/rustup \
    PATH=/usr/local/cargo/bin:$PATH

RUN if [ -f doc/docker/create-bin/build-seldon.sh ]; then \
      JOBS=$(nproc) bash doc/docker/create-bin/build-seldon.sh linux > /root/seldon-archive; \
    else \
      echo no > /root/seldon-archive; \
    fi

RUN ./autogen.sh

RUN CONFIG_SITE=$PWD/depends/x86_64-pc-linux-gnu/share/config.site \
    ./configure \
      --with-seldon="$(cat /root/seldon-archive)" \
      --prefix=$PWD/depends/x86_64-pc-linux-gnu \
      --disable-shared \
      --disable-maintainer-mode \
      --disable-tests \
      --disable-bench \
      --without-gui \
      --with-pic \
      LDFLAGS="-L${BDB_PREFIX}/lib/" \
      CPPFLAGS="-I${BDB_PREFIX}/include/"

RUN make -j$(nproc)

# ── Stage 2: Runtime ───────────────────────────────────────────────────────
FROM debian:12

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ARG BRANCH=release-0.9.0-Positronic-Beta
# Lets an operator check which source a running node was built from: `docker
# image inspect` shows the branch (labels) and, inside the container,
# `cat /usr/local/share/neurai/source-commit` prints the commit it was at.
LABEL org.opencontainers.image.source="https://github.com/NeuraiProject/Neurai" \
      org.opencontainers.image.ref.name="${BRANCH}"

COPY --from=builder /root/Neurai/src/neuraid     /usr/local/bin/neuraid
COPY --from=builder /root/Neurai/src/neurai-cli  /usr/local/bin/neurai-cli
COPY --from=builder /root/neurai-source-commit   /usr/local/share/neurai/source-commit
COPY entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod +x /usr/local/bin/entrypoint.sh

VOLUME ["/data"]

EXPOSE 19100 19101 28332

ENTRYPOINT ["entrypoint.sh"]
