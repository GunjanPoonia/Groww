import { config } from "./config";

export type QuestionValidation =
  | { ok: true; question: string }
  | { ok: false; error: string };

export function validateQuestionInput(value: unknown): QuestionValidation {
  if (typeof value !== "string" || !value.trim()) {
    return { ok: false, error: "Question is required and must be a non-empty string." };
  }

  const question = value.trim();
  if (question.length > config.maxQuestionLength) {
    return {
      ok: false,
      error: `Question must be at most ${config.maxQuestionLength} characters.`,
    };
  }

  return { ok: true, question };
}
