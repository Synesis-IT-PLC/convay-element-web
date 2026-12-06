#!/usr/bin/env bash
#
# Copyright 2026 Synesis IT PLC
#
# SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
# Please see LICENSE files in the repository root for full details.
#
# S-19: checks the headers the Element host actually sends, after a deploy or a Caddyfile change.
#
#     check-headers.sh https://element-v1-166.convay.com [Content-Security-Policy|Content-Security-Policy-Report-Only]
#
# Prints one line per check and exits non-zero if any fails.

set -u

origin="${1:?usage: check-headers.sh <Element origin> [policy header]}"
policy_header="${2:-Content-Security-Policy}"
failures=0

check() {
    local what="$1" ok="$2"
    if [ "$ok" = yes ]; then
        echo "ok    $what"
    else
        echo "FAIL  $what"
        failures=$((failures + 1))
    fi
}

# Whether the headers of a path include a line matching a pattern (header names compared case-insensitively).
has() {
    grep -qiE "$2" <<<"${headers[$1]}" && echo yes || echo no
}

declare -A headers
declare -A status
for path in / /index.html /jitsi.html /config.json /usercontent/ /usercontent/pdf/ /mobile_guide/ /sw.js /decoder-ring/; do
    response="$(curl -sS -o /dev/null -D - "$origin$path" | tr -d '\r')"
    status[$path]="$(head -n1 <<<"$response" | awk '{print $2}')"
    headers[$path]="$response"
done

for path in / /index.html /jitsi.html /config.json /usercontent/ /usercontent/pdf/ /mobile_guide/ /sw.js; do
    check "$path answers 200" "$([ "${status[$path]}" = 200 ] && echo yes || echo no)"
    check "$path HSTS for a year with subdomains" "$(has "$path" '^strict-transport-security: max-age=31536000; includeSubDomains$')"
    check "$path nosniff" "$(has "$path" '^x-content-type-options: nosniff$')"
    check "$path SAMEORIGIN framing" "$(has "$path" '^x-frame-options: SAMEORIGIN$')"
    check "$path no referrer" "$(has "$path" '^referrer-policy: no-referrer$')"
    check "$path permissions policy" "$(has "$path" '^permissions-policy: camera=\(self "https://meet.element.io"\).*payment=\(\)')"
    check "$path one policy header" "$([ "$(grep -ciE "^content-security-policy(-report-only)?:" <<<"${headers[$path]}")" = 1 ] && echo yes || echo no)"
    check "$path policy in $policy_header" "$(has "$path" "^$policy_header: default-src 'none';")"
    check "$path no plugins, framed only by the host" "$(has "$path" "object-src 'none'.*frame-ancestors 'self'|frame-ancestors 'self'.*object-src 'none'")"
done

check "/ talks to the homeserver and Jitsi's server only" "$(has / "connect-src 'self' blob: https://[^ ;]+ https://meet.element.io;")"
check "/jitsi.html frames Jitsi's server only" "$(has /jitsi.html "frame-src https://meet.element.io;")"
check "/usercontent/ names the host for its sandboxed frame" "$(has /usercontent/ "script-src 'self' ${origin} blob: 'wasm-unsafe-eval';")"
check "/decoder-ring/ is gone (404)" "$([ "${status[/decoder-ring/]}" = 404 ] && echo yes || echo no)"

if [ "$failures" -gt 0 ]; then
    echo "$failures check(s) failed"
    exit 1
fi
echo "all checks passed"
