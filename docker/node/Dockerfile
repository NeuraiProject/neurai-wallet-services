# syntax=docker/dockerfile:1.18
# ── Stage 1: Build ─────────────────────────────────────────────────────────
FROM debian:12 AS builder

ARG DEBIAN_FRONTEND=noninteractive
# Branch of github.com/NeuraiProject/Neurai to build. Its latest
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
    xz-utils \
    unzip \
    wget \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /root

# ADD asks GitHub for the tip of BRANCH on every build, so new commits rebuild
# the node from here on. Docker caches a "git clone" by its command text: it
# would keep serving whatever the branch pointed to the first time.
ADD --keep-git-dir=true https://github.com/NeuraiProject/Neurai.git?branch=${BRANCH} /root/Neurai

WORKDIR /root/Neurai/depends

# Mirror tried only when a package's upstream URL fails (samba.org, the ccache
# source, goes unreachable); depends checks every file against its sha256
# from either location.
ARG DEPENDS_FALLBACK=https://bitcoincore.org/depends-sources

RUN make HOST=x86_64-pc-linux-gnu NO_QT=1 \
      FALLBACK_DOWNLOAD_PATH=${DEPENDS_FALLBACK} -j$(nproc)

WORKDIR /root/Neurai

RUN contrib/install_db4.sh ../

ENV BDB_PREFIX=/root/db4

RUN ./autogen.sh

# Testnet schedules Seldon at height 10. Pass the verifier built by depends
# explicitly and check the generated Makefile before compiling the node.
RUN set -eu; \
    prefix="$PWD/depends/x86_64-pc-linux-gnu"; \
    archive="$prefix/lib/libneurai_seldon.a"; \
    set --; \
    if [ -f depends/packages/seldon.mk ]; then \
      test -s "$archive" || { echo "Missing Seldon verifier: $archive" >&2; exit 1; }; \
      set -- "--with-seldon=$archive"; \
    fi; \
    CONFIG_SITE="$prefix/share/config.site" ./configure "$@" \
      --prefix="$prefix" \
      --disable-shared \
      --disable-maintainer-mode \
      --disable-tests \
      --disable-bench \
      --without-gui \
      --with-pic \
      LDFLAGS="-L${BDB_PREFIX}/lib/" \
      CPPFLAGS="-I${BDB_PREFIX}/include/"; \
    if [ -f depends/packages/seldon.mk ]; then \
      grep -Fx "SELDON_ARCHIVE = $archive" src/Makefile || \
        { echo "configure did not enable the Seldon verifier" >&2; exit 1; }; \
    fi

RUN make -j$(nproc)

RUN git rev-parse HEAD > /root/neurai-source-commit \
 && echo "Building Neurai ${BRANCH} at $(cat /root/neurai-source-commit)"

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
