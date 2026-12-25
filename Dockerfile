# Rewuu Feedback Forms CLI — a minimal Alpine image for the Rewuu customer feedback API.
FROM alpine:3.21

RUN apk add --no-cache ca-certificates curl jq \
    && addgroup -S -g 10001 rewuu \
    && adduser -S -D -H -u 10001 -G rewuu rewuu

COPY bin/rewuu /usr/local/bin/rewuu
RUN chmod 0755 /usr/local/bin/rewuu

USER rewuu
ENTRYPOINT ["rewuu"]
CMD ["help"]
