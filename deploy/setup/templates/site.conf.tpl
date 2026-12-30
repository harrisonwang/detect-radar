map $http_user_agent $detectradar_cli_ua {
    default 0;
    "~*^(curl|wget|httpie|xh|fetch|libfetch)/" 1;
}

map "$request_method:$detectradar_cli_ua:$http_accept" $detectradar_cli_ip {
    default 0;
    "~*^(GET|HEAD):1:(?!.*text/html)" 1;
}

map $args $detectradar_cli_en_query {
    "" "lang=en";
    default "lang=en&$args";
}

upstream detectradar_api {
    server 127.0.0.1:8080;
    keepalive 32;
}

server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN} 4.${DOMAIN} 6.${DOMAIN};
${ROBOTS_NOINDEX_HEADER}

    # 证书走 DNS-01，不需要 HTTP-01 webroot，80 只做跳转
    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name ${DOMAIN} 4.${DOMAIN} 6.${DOMAIN};

    ssl_certificate     /etc/nginx/certs/${DOMAIN}/fullchain.cer;
    ssl_certificate_key /etc/nginx/certs/${DOMAIN}/key.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_ciphers 'ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384';

    root /usr/share/nginx/site;
    index index.html;
    charset utf-8;
    error_page 404 /404.html;

    client_max_body_size 1m;

    gzip on;
    gzip_vary on;
    gzip_comp_level 5;
    gzip_min_length 256;
    gzip_proxied any;
    gzip_types
        text/plain
        text/markdown
        text/css
        text/xml
        application/json
        application/javascript
        application/xml
        application/xml+rss
        image/svg+xml;

    add_header Strict-Transport-Security "max-age=63072000" always;
    add_header X-Content-Type-Options "nosniff" always;
${ROBOTS_NOINDEX_HEADER}

    location = /sitemap_index.xml {
        return 301 https://$host/sitemap.xml;
    }

    location ~ ^/zh(?:/(.*))?$ {
        return 301 https://${DOMAIN}/$1;
    }

    location = /404.html {
        try_files /404.html =404;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
    }

    location = /robots.txt {
        default_type text/plain;
        if ($host ~* "^(4|6)\.") {
            return 200 "User-agent: *\nDisallow: /\n";
        }
        try_files /robots.txt =404;
    }

    location = /health {
        proxy_pass http://detectradar_api/api/v1/health;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location ^~ /api/ {
        proxy_pass http://detectradar_api/api/;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;

        # 出口 IP↔本机的 TCP 往返时延（µs）。真值只有持有客户端连接的 nginx 看得见；
        # proxy_set_header 会覆写客户端自带的同名头，杜绝伪造。见 server/internal/netprobe/rtt.go。
        proxy_set_header X-TCP-RTT    $tcpinfo_rtt;
        proxy_set_header X-TCP-RTTVAR $tcpinfo_rttvar;
        proxy_set_header X-Client-Port $remote_port;
        proxy_set_header X-Server-Addr $server_addr;
        proxy_set_header X-Server-Port $server_port;

        proxy_connect_timeout 5s;
        proxy_send_timeout 30s;
        proxy_read_timeout 30s;
    }

    location ^~ /c/ {
        proxy_pass http://detectradar_api/c/;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-TCP-RTT    $tcpinfo_rtt;
        proxy_set_header X-TCP-RTTVAR $tcpinfo_rttvar;
        proxy_set_header X-Client-Port $remote_port;
        proxy_set_header X-Server-Addr $server_addr;
        proxy_set_header X-Server-Port $server_port;
        proxy_connect_timeout 5s;
        proxy_send_timeout 15s;
        proxy_read_timeout 15s;
    }

    location ^~ /_astro/ {
        try_files $uri =404;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        add_header Cache-Control "public, max-age=31536000, immutable";
        access_log off;
    }

    location ^~ /modules/ {
        try_files $uri =404;
        default_type text/plain;
        charset utf-8;
        charset_types text/plain application/javascript;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Robots-Tag "noindex, nofollow" always;
        add_header Cache-Control "public, max-age=300" always;
    }

    location ~* \.(jpg|jpeg|png|gif|ico|css|js|svg|webp|woff2?)$ {
        try_files $uri =404;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        add_header Cache-Control "public, max-age=2592000, immutable";
        access_log off;
    }

    location ~* \.md$ {
        default_type text/markdown;
        charset utf-8;
        charset_types text/markdown;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        try_files $uri =404;
    }

    location = / {
        if ($detectradar_cli_ip = 1) {
            return 418;
        }
        if ($host ~* "^(4|6)\.") {
            return 302 https://${DOMAIN}/;
        }
        error_page 418 = @cli_ip;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        add_header Vary "User-Agent, Accept" always;
        try_files /index.html =404;
    }

    location = /en {
        if ($detectradar_cli_ip = 1) {
            return 418;
        }
        error_page 418 = @cli_ip_en;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        add_header Vary "User-Agent, Accept" always;
        return 301 https://${DOMAIN}/en/$is_args$args;
    }

    location = /en/ {
        if ($detectradar_cli_ip = 1) {
            return 418;
        }
        error_page 418 = @cli_ip_en;
        add_header Strict-Transport-Security "max-age=63072000" always;
        add_header X-Content-Type-Options "nosniff" always;
    ${ROBOTS_NOINDEX_HEADER}
        add_header Vary "User-Agent, Accept" always;
        try_files /en/index.html =404;
    }

    location @cli_ip {
        proxy_pass http://detectradar_api/api/v1/ip/text$is_args$args;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-TCP-RTT    $tcpinfo_rtt;
        proxy_set_header X-TCP-RTTVAR $tcpinfo_rttvar;
        proxy_set_header X-Client-Port $remote_port;
        proxy_set_header X-Server-Addr $server_addr;
        proxy_set_header X-Server-Port $server_port;
        proxy_connect_timeout 5s;
        proxy_send_timeout 15s;
        proxy_read_timeout 15s;
    }

    location @cli_ip_en {
        proxy_pass http://detectradar_api/api/v1/ip/text?$detectradar_cli_en_query;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Connection "";
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-Host $host;
        proxy_set_header X-TCP-RTT    $tcpinfo_rtt;
        proxy_set_header X-TCP-RTTVAR $tcpinfo_rttvar;
        proxy_set_header X-Client-Port $remote_port;
        proxy_set_header X-Server-Addr $server_addr;
        proxy_set_header X-Server-Port $server_port;
        proxy_connect_timeout 5s;
        proxy_send_timeout 15s;
        proxy_read_timeout 15s;
    }

    location / {
        try_files $uri $uri/ =404;
    }

    location ~ /\. {
        deny all;
        access_log off;
        log_not_found off;
    }
}
