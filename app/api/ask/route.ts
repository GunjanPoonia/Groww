import { NextResponse } from "next/server";
import { config } from "../../../lib/config";
import { classifyQuestion } from "../../../lib/guardrails";
import { logEvent } from "../../../lib/logger";
import { generateAnswer } from "../../../lib/rag/generator";
import { notFoundAnswer, refusalAnswer, safeFallbackAnswer } from "../../../lib/rag/responses";
import { retrieve } from "../../../lib/rag/retriever";
import type { AskResponse, QueryClassification, SourceCitation } from "../../../lib/rag/types";
import { fallbackCitation } from "../../../lib/sources";
import { validateQuestionInput } from "../../../lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function buildResponse(
  answer: string,
  citation: SourceCitation,
  classification: QueryClassification,
  refused: boolean,
): AskResponse {
  return {
    answer,
    citation,
    classification,
    lastUpdatedFromSources: config.sourceLastUpdated,
    refused,
  };
}

export async function POST(request: Request): Promise<NextResponse> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const validation = validateQuestionInput((payload as { question?: unknown })?.question);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  const guard = classifyQuestion(validation.question);
  logEvent("retrieval", {
    event: "request_classified",
    classification: guard.classification,
    questionLength: guard.safeQuestion.length,
    needsClarification: guard.needsClarification,
    reason: guard.reason ?? "",
  });

  if (guard.refused || guard.needsClarification) {
    const citation = fallbackCitation();
    return NextResponse.json(
      buildResponse(
        refusalAnswer(guard.classification, citation),
        citation,
        guard.classification,
        guard.refused,
      ),
    );
  }

  try {
    const retrieval = await retrieve(guard.safeQuestion);
    if (!retrieval.selectedSource || retrieval.chunks.length === 0) {
      const citation = fallbackCitation();
      return NextResponse.json(buildResponse(notFoundAnswer(citation), citation, "FACTUAL_NOT_FOUND", false));
    }

    const answer = await generateAnswer(
      guard.safeQuestion,
      retrieval,
      retrieval.selectedSource,
      config.sourceLastUpdated,
    );

    return NextResponse.json(
      buildResponse(answer, retrieval.selectedSource, "FACTUAL_ANSWERABLE", false),
    );
  } catch (error) {
    logEvent("error", {
      event: "ask_failed",
      message: error instanceof Error ? error.message : String(error),
    });
    const citation = fallbackCitation();
    return NextResponse.json(buildResponse(safeFallbackAnswer(citation), citation, "FACTUAL_NOT_FOUND", false));
  }
}

export function GET(): NextResponse {
  return NextResponse.json({ error: "Use POST /api/ask." }, { status: 405 });
}
