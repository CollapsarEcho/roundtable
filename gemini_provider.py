"""Gemini Developer API adapter. The subprocess has no tools or project context."""
import http.client
import json
import re
import sys


class Gemini:
    key = "gemini"
    name = "Gemini"
    reads_files = False

    def __init__(self, api_key, model="gemini-3.5-flash-lite"):
        if not re.fullmatch(r"[a-zA-Z0-9._-]+", model):
            raise ValueError("Invalid Gemini model ID")
        self.api_key = api_key.strip()
        self.model = model

    def options(self):
        return {"models": [{"id": self.model, "name": self.model, "efforts": []}],
                "model": self.model, "effort": ""}

    def status(self, usage=False):
        return {"online": bool(self.api_key), "note": "API key set" if self.api_key else "Set GEMINI_API_KEY and restart",
                "warn": "Text only. Messages and reports go to Google."}

    def command(self, cwd, session, readable=(), choice=None):
        return [sys.executable, "-I", __file__, self.model]

    def encode(self, prompt):
        # Private pipe only. Neither argv nor the child environment contains the key.
        return json.dumps([self.api_key, prompt]).encode()

    def parse(self, event, turn):
        if "error" in event:
            turn.error = event["error"]
        elif event.get("text"):
            turn.final = event["text"]
            turn.set_text(turn.final)


def generate(model, key, prompt):
    if not key:
        return {"error": "Set GEMINI_API_KEY and restart Roundtable."}
    conn = http.client.HTTPSConnection("generativelanguage.googleapis.com", timeout=120)
    try:
        body = json.dumps({"contents": [{"role": "user", "parts": [{"text": prompt}]}]})
        conn.request("POST", "/v1beta/models/" + model + ":generateContent", body,
                     {"Content-Type": "application/json", "x-goog-api-key": key})
        response = conn.getresponse()
        if response.status != 200:
            return {"error": "Gemini HTTP %d. Check your API key, model and quota." % response.status}
        candidate = json.load(response)["candidates"][0]
        if candidate.get("finishReason") != "STOP":
            return {"error": "Gemini did not complete its answer. Try a shorter request."}
        text = "".join(p.get("text", "") for p in candidate["content"]["parts"] if not p.get("thought"))
        return {"text": text} if text.strip() else {"error": "Gemini returned no visible text."}
    except (OSError, http.client.HTTPException, ValueError, KeyError, IndexError, TypeError, AttributeError):
        return {"error": "Gemini unavailable or response blocked. Check connectivity and model access."}
    finally:
        conn.close()


if __name__ == "__main__":
    print(json.dumps(generate(sys.argv[1], *json.load(sys.stdin))))
