# Rewuu Feedback Forms CLI

[Rewuu Feedback Forms](https://rewuu.com/) is AI customer feedback software. This image packages a small Alpine Linux container with a command-line helper for the Rewuu customer feedback API.

The container includes `curl`, `jq`, and the `rewuu` CLI. It runs as a non-root user and ships with no credentials or configuration.

## Run

```sh
docker run --rm rewuu/rewuu-cli:1.0.0 --help
docker run --rm -e REWUU_API_KEY="$REWUU_API_KEY" rewuu/rewuu-cli:1.0.0 version
```

## Commands

| Command | What it does |
| --- | --- |
| `rewuu help` | Show usage. |
| `rewuu version` | Print the CLI version. |
| `rewuu conversations [--form ID] [--limit N] [--cursor TOKEN] [--since TIME]` | List recent customer conversations, newest first. |
| `rewuu get-conversation <id>` | Read one conversation with its questions and answers. |
| `rewuu send-event <json-file \| - \| JSON>` | Send one event to a published form. |

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `REWUU_API_KEY` | Yes | A Rewuu API key. A read-only key can list and read conversations; sending events needs a full-access key. |
| `REWUU_API_BASE` | No | Defaults to `https://rewuu.com`. Must be an `https://` URL. |

Create an API key under **Settings → Integrations** in your Rewuu dashboard: <https://rewuu.com/dashboard/settings?section=integrations&view=keys>.

## Examples

### List conversations

```sh
docker run --rm \
  -e REWUU_API_KEY="$REWUU_API_KEY" \
  rewuu/rewuu-cli:1.0.0 conversations --limit 10
```

Filter by form and date:

```sh
docker run --rm \
  -e REWUU_API_KEY="$REWUU_API_KEY" \
  rewuu/rewuu-cli:1.0.0 conversations --form FORM_ID --since 2026-01-01T00:00:00Z
```

### Read one conversation

```sh
docker run --rm \
  -e REWUU_API_KEY="$REWUU_API_KEY" \
  rewuu/rewuu-cli:1.0.0 get-conversation CONVERSATION_ID
```

### Send an event

```sh
docker run --rm \
  -e REWUU_API_KEY="$REWUU_API_KEY" \
  -v "$PWD/event.json:/event.json:ro" \
  rewuu/rewuu-cli:1.0.0 send-event /event.json
```

The event is a JSON object with `form_id`, `type`, and `details`:

```json
{
  "form_id": "11111111-1111-4111-8111-111111111111",
  "type": "order.delivered",
  "details": { "order_id": "1234" }
}
```

The same file can be piped through standard input:

```sh
cat event.json | docker run --rm -i \
  -e REWUU_API_KEY="$REWUU_API_KEY" \
  rewuu/rewuu-cli:1.0.0 send-event -
```

## Resources

- Website: [rewuu.com](https://rewuu.com/)
- Terminal guide: [rewuu.com/integrations/terminal](https://rewuu.com/integrations/terminal)
- API: [rewuu.com/integrations/api](https://rewuu.com/integrations/api)
- Privacy policy: [rewuu.com/privacy](https://rewuu.com/privacy)
- Terms of service: [rewuu.com/terms](https://rewuu.com/terms)

## License

MIT
