#!/bin/sh
set -eu
export DEBIAN_FRONTEND=noninteractive

if [ "$(uname -s)" != Linux ] || [ "$(id -u)" != 0 ]; then
  echo '请在 Debian 13 上以 root 身份运行（sudo sh server/install.sh）。' >&2
  exit 1
fi
. /etc/os-release
if [ "$ID:$VERSION_ID" != debian:13 ]; then
  echo '当前安装脚本支持 Debian 13。' >&2
  exit 1
fi
arch=$(dpkg --print-architecture)
case "$arch" in
  arm64) swift_platform=debian13-aarch64 ;;
  amd64) swift_platform=debian13 ;;
  *) echo "不支持的架构：$arch" >&2; exit 1 ;;
esac

if [ -n "${GO_JUDGE_PARALLELISM:-}" ]; then
  case "$GO_JUDGE_PARALLELISM" in
    ''|0*|*[!0-9]*)
      echo "GO_JUDGE_PARALLELISM 必须是正整数：$GO_JUDGE_PARALLELISM" >&2
      exit 1
      ;;
  esac
  go_judge_parallelism=$GO_JUDGE_PARALLELISM
else
  # 不省略 -parallelism，避免 go-judge 默认按 NumCPU() 并发编译导致内存溢出；
  # 按宿主机内存与核数给保守默认值，兼顾 4 GiB 本地 Lima 虚拟机与生产机。
  mem_mib=$(awk '/^MemTotal:/ { print int($2 / 1024) }' /proc/meminfo)
  cpu_count=$(nproc)
  if [ "$mem_mib" -ge 12000 ] && [ "$cpu_count" -ge 4 ]; then
    go_judge_parallelism=3
  elif [ "$mem_mib" -ge 7500 ] && [ "$cpu_count" -ge 2 ]; then
    go_judge_parallelism=2
  else
    go_judge_parallelism=1
  fi
fi

# 只有脚本或并发配置变化、或上次安装未完成时才执行，日常启动不访问软件源。
state_dir=/var/lib/pioneer-judge
script_hash=$({ cat "$0"; printf '\nparallelism=%s\n' "$go_judge_parallelism"; } | sha256sum | cut -d ' ' -f 1)
if [ -f "$state_dir/provision.sha256" ] && [ "$(cat "$state_dir/provision.sha256")" = "$script_hash" ]; then
  exit 0
fi

# 系统软件源直连；下载代理只用于下方的 GitHub 发布包。
apt-get -o Acquire::http::Proxy=DIRECT -o Acquire::https::Proxy=DIRECT -o Acquire::Retries=3 update
apt-get -o Acquire::http::Proxy=DIRECT -o Acquire::https::Proxy=DIRECT install -y --no-install-recommends \
  clang g++ python3-clang python3-pygments curl ca-certificates gnupg \
  default-jdk-headless nodejs node-typescript libnode-dev golang-go rustc \
  mono-mcs kotlin php-cli ruby lua5.4 perl r-base-core \
  binutils-gold git libcurl4-openssl-dev libedit-dev libicu-dev \
  libncurses-dev libpython3-dev libsqlite3-dev libstdc++-14-dev \
  libxml2-dev pkg-config tzdata unzip uuid-dev zip rsync xz-utils

# Swift 官方 Debian 工具链，使用与服务器架构匹配的发布包。
swift_version=6.4.2
swift_dir=/usr/local/swift
if [ ! -x "$swift_dir/usr/bin/swiftc" ]; then
  swift_package="swift-${swift_version}-RELEASE-${swift_platform}"
  swift_url="https://download.swift.org/swift-${swift_version}-release/${swift_platform}/swift-${swift_version}-RELEASE/${swift_package}.tar.gz"
  swift_tmp=$(mktemp -d /usr/local/.swift.XXXXXX)
  trap 'rm -rf "$swift_tmp"' EXIT
  curl -fsSL --compressed --retry 3 "$swift_url.sig" -o "$swift_tmp/swift.tar.gz.sig"
  curl -fsSL --compressed https://www.swift.org/keys/all-keys.asc -o "$swift_tmp/keys.asc"
  gpg --batch --homedir "$swift_tmp" --import "$swift_tmp/keys.asc"
  mkdir -p /var/cache/pioneer-judge
  swift_archive="/var/cache/pioneer-judge/${swift_package}.tar.gz"
  curl -fL --retry 3 -C - "$swift_url" -o "$swift_archive"
  gpg --batch --homedir "$swift_tmp" --verify "$swift_tmp/swift.tar.gz.sig" "$swift_archive"
  mkdir -p "$swift_tmp/toolchain"
  tar -xzf "$swift_archive" -C "$swift_tmp/toolchain" --strip-components=1
  mv "$swift_tmp/toolchain" "$swift_dir"
  rm "$swift_archive"
fi

go_judge_url="https://github.com/criyle/go-judge/releases/download/v1.14.0/go-judge_1.14.0_linux_${arch}"
if [ -n "${GO_JUDGE_PROXY:-}" ]; then
  curl --proxy "$GO_JUDGE_PROXY" -fsSL --retry 3 "$go_judge_url" -o /usr/local/bin/go-judge.new
else
  curl -fsSL --retry 3 "$go_judge_url" -o /usr/local/bin/go-judge.new
fi
chmod +x /usr/local/bin/go-judge.new
mv /usr/local/bin/go-judge.new /usr/local/bin/go-judge
# 运行时的发行版配置采用与库文件相同的只读挂载。
{
  echo 'mount:'
  for path in /bin /lib /lib64 /usr /etc/ld.so.cache /etc/alternatives /etc/mono /etc/java-21-openjdk /etc/R; do
    [ -e "$path" ] || continue
    printf '  - {type: bind, source: %s, target: %s, readonly: true}\n' "$path" "$path"
  done
  for path in /dev/null /dev/urandom /dev/random /dev/zero /dev/full; do
    printf '  - {type: bind, source: %s, target: %s}\n' "$path" "$path"
  done
  cat <<'EOF'
  - {type: tmpfs, target: /w, data: 'size=512m,nr_inodes=32k'}
  - {type: tmpfs, target: /tmp, data: 'size=512m,nr_inodes=32k'}
proc: true
workDir: /w
uid: 1536
gid: 1536
symLink:
  - {linkPath: /dev/fd, target: /proc/self/fd}
  - {linkPath: /dev/stdin, target: /proc/self/fd/0}
  - {linkPath: /dev/stdout, target: /proc/self/fd/1}
  - {linkPath: /dev/stderr, target: /proc/self/fd/2}
EOF
} > /etc/pioneer-judge-mount.yaml

cat > /etc/systemd/system/go-judge.service <<EOF
[Unit]
Description=Pioneer code execution sandbox
After=network.target

[Service]
ExecStart=/usr/local/bin/go-judge -http-addr 127.0.0.1:5050 -parallelism ${go_judge_parallelism} -mount-conf /etc/pioneer-judge-mount.yaml

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable go-judge
systemctl restart go-judge
mkdir -p "$state_dir"
printf '%s\n' "$script_hash" > "$state_dir/provision.sha256"
