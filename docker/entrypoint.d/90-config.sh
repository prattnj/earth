#!/bin/sh
# Generate runtime config from environment variables.
set -e
cat > /usr/share/nginx/html/config.js <<EOF
window.EARTH_CONFIG = {
  ionToken: '${CESIUM_ION_TOKEN:-}',
}
EOF
