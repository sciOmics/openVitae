# The coach and assistants

## The coach

<img src="images/coach.png" width="300" alt="The coach answering a question about the week, with what it looked up">

**More → Coach** answers questions about your training, recovery and plans, such as "How did this week go?", "Am I ramping up too fast?" or "What should my long run be on Saturday?". It uses a language model you choose, and looks things up in your log to answer. The coach only reads: it can't change anything.

### Setting it up

In **Settings → Coach**, choose the model:

- **On your network:** run a model on a computer at home with Ollama, LM Studio, llama.cpp or vLLM. Choose **OpenAI-compatible**, and give its address (for example `http://192.168.1.20:11434/v1` for Ollama) and the model's name. Nothing leaves your network.
- **A hosted service:** any OpenAI-compatible service, or **Anthropic** for Claude, with your API key. The key is stored encrypted and never shown again.

**Test** checks the connection without sending anything from your log.

### What it may look at

**What it may look at** lists the kinds of data the coach may look up: your profile, training, body and recovery, your journal and symptoms, plans and goals, and food. Each is one of:

- **Always:** it looks without asking.
- **Ask** (the first setting for every kind): when it wants to look, the question stops and the coach says what it wants to see, such as "To answer, the coach wants to look at your journal and symptoms". Choose **Allow once** (for this question), **Always allow** (it's set to Always here), or **Don't allow**: it answers with what it has.
- **Never:** it can't look, and isn't offered the tools to.

Only what it looks up goes to the model, and with a hosted service, that means it leaves your server. A lookup that mixes kinds, such as the weekly report (training, with body numbers and symptoms), leaves out the kinds it hasn't been allowed. The **weekly review** runs with nobody there to ask, so it only looks at kinds set to Always. Logging a note and drafting a plan count as asking: they work with kinds set to Ask, since you asked for them.

Under each answer, **Looked at** lists what the coach looked up, and **Show what was sent** shows exactly what went to the model.

### Logging from a note

**Log a note** reads something you'd write in a notebook, such as "bench 3x8 @ 135, pull-ups 3x10, then 20 min easy bike, weighed 162.4", and turns it into a workout with its sets, other activities and measurements. You see what it found before anything is saved: tick what to keep, pick the right exercise for any it didn't recognise, then **Save**. Units and exercise names are checked against your library.

### Drafting a plan

**Draft** on the [plan](plans-races-and-goals.md#training-plans) asks the coach for the next few weeks of workouts, from what you ask for ("four runs a week, a long run on Sundays, two strength sessions") and your last six weeks of training. You pick which to add. It needs training and plans set to Always or Ask.

### Drafting a workout

**Ask the coach** on [Workouts](workouts.md#a-workout-from-the-coach) drafts one workout from what you ask for ("45 minutes of upper body with dumbbells", "a stretching routine for tight hips"). It uses only exercises from your library, with weights based on your last six weeks of strength sets. You can rename it, then **Start now** or **Save as template**. It needs training set to Always or Ask.

### Photos

With a model that takes images, the camera buttons in [Food](food.md#from-a-photo) (**Read a label**, **Estimate from a photo**) and [Supplements](body-and-supplements.md#ticking-them-off) (**Read the label**) send it that one photo, made smaller first, and nothing else. The photo isn't kept, and the result is filled in for you to check.

### Weekly review

Turn on **Weekly review**, and on the first morning of each week, the coach reviews the week before, from the kinds of data set to Always. It joins your conversation, and arrives as a [notification](notifications.md) if you've set those up.

The conversation is kept until you **Clear** it. The coach can be wrong, and it isn't a doctor: for pain or anything worrying, see a professional.

## Assistants over MCP

Assistants that speak the Model Context Protocol (MCP), such as Claude Code, can read your log too, with the same tools the coach uses:

1. In **Settings → Sign-in and security → Access tokens**, make a token with **It can: Assistant**, and tick what it may look at, as for the coach: the journal, symptoms and food are off at first. It's shown once, with the command to add it to Claude Code: copy it then.
2. In the assistant, add an MCP server at your openVitae address followed by `/mcp` (for example `https://fitness.example.com/mcp`), sending the token as a bearer token. [Deploying](../DEPLOYMENT.md#7-scripts-and-phone-shortcuts-optional) has the command for Claude Code too.

An assistant token only reaches these tools, and asking for a kind of data it wasn't given gets a refusal. A read-only token works too, but sees everything.

Revoke the token in the same place whenever you like.
