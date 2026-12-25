# Phase 6: AI engineering and the knowledge assistant

**Status:** outline. Model APIs, SDKs and prices change fastest of anything in this program, so Kiro researches current docs before detailing each checkpoint.

**Goal:** a multi-tenant knowledge assistant that answers from your documents with citations, measured by evaluations that run in CI, deployed and monitored for cost and quality.

**Project:** Project 3 (AI-Powered Enterprise Knowledge Management & RAG Platform). It turns your earlier idea of an issue-fixing assistant over technical documentation into a production system.

## Decisions at the start of this phase

- Model providers (OpenAI, Gemini, a local model through Ollama) and a monthly API budget.
- Where Qdrant runs (managed free tier or self-hosted).

## Checkpoints

### 6.1 LLM fundamentals

- Tokens, context windows, temperature and sampling, structured output, streaming.
- One provider layer over OpenAI, Gemini and Ollama, with timeouts, retries and cost tracking.
- Exit sketch: explain why the same prompt gives different answers and how you control it.

### 6.2 Document ingestion

- Upload PDFs and DOCX files, extract text, chunk it, attach metadata.
- Generate embeddings in a BullMQ worker and store them in Qdrant, filtered per tenant.
- Exit sketch: a large upload returns immediately and its processing status is visible.

### 6.3 RAG with citations

- Semantic search, filters, reranking, context assembly within a token budget.
- Prompts that answer only from the retrieved context, with citations to source chunks.
- Exit sketch: every answer links to the passages it used, and "I don't know" happens when it should.

### 6.4 Evaluations in CI

- A test set of questions and expected sources.
- Retrieval metrics and answer-quality checks that run on every pull request.
- Exit sketch: a change that hurts retrieval fails the build.

### 6.5 Agents and MCP

- Tool calling, an agent loop with step and cost limits.
- Tools that search documents, fetch ticket history and query internal APIs.
- An MCP server that exposes your tools to other clients.
- Exit sketch: the agent produces a troubleshooting report and you can trace every tool call.

### 6.6 AI security and cost limits

- Prompt-injection defenses for documents and tool output, sensitive data protection.
- Tenant-level isolation of documents and embeddings, RBAC, rate limits.
- Token budgets per tenant and alerts on spend.
- Exit sketch: a malicious document can't make the assistant leak another tenant's data.

### 6.7 Deploy and monitor

- Deploy the API, the document worker, Qdrant, PostgreSQL, Redis and the frontend on ECS.
- Monitor token use, LLM latency, retrieval quality, failed jobs and API cost.
- Exit sketch: a dashboard that answers "is the assistant getting worse or more expensive?"
