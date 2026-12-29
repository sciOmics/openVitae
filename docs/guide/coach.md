# The coach and assistants

## The coach

<img src="images/coach.png" width="300" alt="The coach answering a question about the week, with what it looked up">

**More → Coach** answers questions about your training, recovery and plans, such as "How did this week go?", "Am I ramping up too fast?" or "What should my long run be on Saturday?". It uses a language model you choose, and looks things up in your log to answer. The coach only reads: it can't change anything.

### Setting it up

In **Settings → Connections → Coach**, choose the model:

- **On your network:** run a model on a computer at home with Ollama, LM Studio, llama.cpp or vLLM. Choose **OpenAI-compatible**, and give its address (for example `http://192.168.1.20:11434/v1` for Ollama) and the model's name. Nothing leaves your network.
- **A hosted service:** any OpenAI-compatible service, or **Anthropic** for Claude, with your API key. The key is stored encrypted and never shown again.

**Test** checks the connection without sending anything from your log.

### What it may look at

**What it may look at** lists the kinds of data the coach may look up: your profile, training, body and recovery, your journal and symptoms, plans and goals, and food. The journal, symptoms and food are off at first. Only what it looks up in the kinds you allow goes to the model, and with a hosted service, that means it leaves your server.

Under each answer, **Looked at** lists what the coach looked up, and **Show what was sent** shows exactly what went to the model.

### Logging from a note

**Log a note** reads something you'd write in a notebook, such as "bench 3x8 @ 135, pull-ups 3x10, then 20 min easy bike, weighed 162.4", and turns it into a workout with its sets, other activities and measurements. You see what it found before anything is saved: tick what to keep, pick the right exercise for any it didn't recognise, then **Save**. Units and exercise names are checked against your library.

### Drafting a plan

**Draft** on the [plan](plans-races-and-goals.md#training-plans) asks the coach for the next few weeks of workouts, from what you ask for ("four runs a week, a long run on Sundays, two strength sessions") and your last six weeks of training. You pick which to add. It needs training and plans shared with the coach.

### Photos

With a model that takes images, the camera buttons in [Food](food.md#from-a-photo) (**Read a label**, **Estimate from a photo**) and [Supplements](body-and-supplements.md#ticking-them-off) (**Read the label**) send it that one photo, made smaller first, and nothing else. The photo isn't kept, and the result is filled in for you to check.

### Weekly review

Turn on **Weekly review**, and on the first morning of each week, the coach reviews the week before. It joins your conversation, and arrives as a [notification](notifications.md) if you've set those up.

The conversation is kept until you **Clear** it. The coach can be wrong, and it isn't a doctor: for pain or anything worrying, see a professional.

## Assistants over MCP

Assistants that speak the Model Context Protocol (MCP), such as Claude Code, can read your log too, with the same tools the coach uses:

1. In **Settings → Security → Access tokens**, make a token with **It can: Assistant**, and tick what it may look at, as for the coach: the journal, symptoms and food are off at first. It's shown once, with the command to add it to Claude Code: copy it then.
2. In the assistant, add an MCP server at your openVitae address followed by `/mcp` (for example `https://fitness.example.com/mcp`), sending the token as a bearer token. [Deploying](../DEPLOYMENT.md#7-scripts-and-phone-shortcuts-optional) has the command for Claude Code too.

An assistant token only reaches these tools, and asking for a kind of data it wasn't given gets a refusal. A read-only token works too, but sees everything.

Revoke the token in the same place whenever you like.
