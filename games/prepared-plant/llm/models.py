"""Model providers for an LLM table, and a recorder that makes a game replayable.

Every provider answers one question: given a system prompt, a user prompt and
a JSON schema, return a JSON object. The engine never sees the provider.

    anthropic        Claude, through the official Anthropic SDK (structured outputs)
    openai-compatible  any server that speaks the OpenAI chat API (OpenAI, Gemini's
                     compatible endpoint, a local Ollama or vLLM), through the
                     `openai` package; pass --base-url and the key variable
    fake             a deterministic stand-in for tests: no network, no cost

The recorder stores each call under a hash of (provider, model, prompts,
schema). A recorded game replays exactly, offline and free, and a replay
fails loudly if any prompt changed.
"""
import hashlib, json, os


class ModelError(Exception):
    pass


class Anthropic:
    name = 'anthropic'

    def __init__(self, model='claude-opus-5-5', effort='medium', max_tokens=16000):
        import anthropic  # imported here so the fake provider needs no SDK
        self.sdk = anthropic
        self.client = anthropic.Anthropic()
        self.model, self.effort, self.max_tokens = model, effort, max_tokens

    def ask(self, system, prompt, schema):
        try:
            resp = self.client.beta.messages.create(
                model=self.model,
                max_tokens=self.max_tokens,
                system=system,
                messages=[{"role": "user", "content": prompt}],
                output_config={"effort": self.effort, "format": {"type": "json_schema", "schema": schema}},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
            )
        except TypeError as e:
            if "authentication" not in str(e):
                raise
            raise ModelError("no Anthropic credentials: run `ant auth login` or set ANTHROPIC_API_KEY") from e
        except self.sdk.AuthenticationError as e:
            raise ModelError("Anthropic refused the credentials: run `ant auth login` or set ANTHROPIC_API_KEY") from e
        except self.sdk.RateLimitError as e:
            raise ModelError("Anthropic rate limit, still after retries") from e
        except self.sdk.APIStatusError as e:
            raise ModelError(f"Anthropic API error {e.status_code}: {e.message}") from e
        except self.sdk.APIConnectionError as e:
            raise ModelError("could not reach the Anthropic API") from e
        if resp.stop_reason == "refusal":
            raise ModelError(f"the model declined: {getattr(resp.stop_details, 'category', None)}")
        if resp.stop_reason == "max_tokens":
            raise ModelError("the answer was cut off at max_tokens")
        text = next((b.text for b in resp.content if b.type == "text"), None)
        if text is None:
            raise ModelError("no text in the answer")
        u = resp.usage
        return json.loads(text), {"model": resp.model, "input_tokens": u.input_tokens, "output_tokens": u.output_tokens}


class OpenAICompatible:
    """Not exercised in this repo's tests: it needs the `openai` package and a server."""
    name = 'openai-compatible'

    def __init__(self, model, base_url=None, key_env='OPENAI_API_KEY', max_tokens=4000):
        try:
            import openai
        except ImportError as e:
            raise ModelError("pip install openai to use an OpenAI-compatible provider") from e
        self.client = openai.OpenAI(base_url=base_url, api_key=os.environ.get(key_env, 'none'))
        self.model, self.max_tokens = model, max_tokens

    def ask(self, system, prompt, schema):
        resp = self.client.chat.completions.create(
            model=self.model,
            max_tokens=self.max_tokens,
            messages=[{"role": "system", "content": system}, {"role": "user", "content": prompt}],
            response_format={"type": "json_schema", "json_schema": {"name": "answer", "schema": schema, "strict": True}},
        )
        text = resp.choices[0].message.content
        if not text:
            raise ModelError("no text in the answer")
        u = resp.usage
        return json.loads(text), {"model": resp.model, "input_tokens": getattr(u, 'prompt_tokens', None),
                                  "output_tokens": getattr(u, 'completion_tokens', None)}


class Fake:
    """Picks the first listed choices: enough to drive the whole loop in tests."""
    name = 'fake'
    model = 'fake'

    def ask(self, system, prompt, schema):
        props = schema['properties']
        if 'pathway' in props:
            return {"pathway": props['pathway']['enum'][0], "stance": props['stance']['enum'][0],
                    "reason": "fake"}, {"model": "fake"}
        ids = props['actions']['items']['enum']
        return {"estimate": 50, "actions": ids[:3], "plant_state": "dayjob", "accept_alliances": True,
                "reason": "fake"}, {"model": "fake"}


class Recorder:
    """Wraps a provider. mode 'record' calls it and saves; 'replay' only reads."""

    def __init__(self, provider, path, mode='record'):
        self.p, self.path, self.mode = provider, path, mode
        self.calls = {}
        self.spent = {"calls": 0, "input_tokens": 0, "output_tokens": 0}
        if os.path.exists(path):
            with open(path) as f:
                for line in f:
                    row = json.loads(line)
                    self.calls[row['key']] = row

    def key(self, system, prompt, schema):
        h = hashlib.sha256()
        for part in (self.p.name, getattr(self.p, 'model', ''), system, prompt, json.dumps(schema, sort_keys=True)):
            h.update(part.encode())
            h.update(b'\0')
        return h.hexdigest()

    def ask(self, system, prompt, schema):
        k = self.key(system, prompt, schema)
        if k in self.calls:
            return self.calls[k]['answer']
        if self.mode == 'replay':
            raise ModelError("replay: this prompt was never recorded (the rules, the view or the model changed)")
        answer, meta = self.p.ask(system, prompt, schema)
        row = {"key": k, "provider": self.p.name, "model_key": getattr(self.p, 'model', ''), "meta": meta, "prompt": prompt, "answer": answer}
        self.calls[k] = row
        os.makedirs(os.path.dirname(os.path.abspath(self.path)), exist_ok=True)
        with open(self.path, 'a') as f:
            f.write(json.dumps(row, ensure_ascii=False) + '\n')
        self.spent["calls"] += 1
        for t in ("input_tokens", "output_tokens"):
            self.spent[t] += meta.get(t) or 0
        return answer


def make(provider, model=None, base_url=None, key_env=None, effort='medium'):
    if provider == 'anthropic':
        return Anthropic(model or 'claude-opus-5-5', effort=effort)
    if provider == 'openai-compatible':
        if not model:
            raise ModelError("--model is required for an OpenAI-compatible provider")
        return OpenAICompatible(model, base_url=base_url, key_env=key_env or 'OPENAI_API_KEY')
    if provider == 'fake':
        return Fake()
    raise ModelError(f"unknown provider {provider}")
