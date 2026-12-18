export const factLabels = [
  "expense ratio",
  "exit load",
  "lock-in",
  "lock in",
  "minimum sip",
  "minimum investment",
  "riskometer",
  "benchmark",
  "fund manager",
];

const stopWords = new Set([
  "what", "is", "the", "of", "for", "in", "a", "to", "and", "how", "much", "does", "do", "are",
  "with", "by", "from", "on", "this", "that", "please", "tell", "me", "about",
  "hdfc", "fund", "funds", "direct", "growth", "plan", "mutual", "scheme",
]);

export function keywordScore(text: string, question: string): number {
  const lowerQuestion = question.toLowerCase();
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2 && !stopWords.has(word));
  const lower = text.toLowerCase();

  let score = words.reduce((total, word) => total + (lower.includes(word) ? 1 : 0), 0);
  if (factLabels.some((label) => lowerQuestion.includes(label) && lower.includes(label))) {
    score += 5;
  }
  if (/^[a-z]/.test(text.trim())) score -= 3;
  if (/see more/i.test(text)) score -= 4;
  if ((text.match(/₹/g) ?? []).length > 1) score -= 3;
  if ((text.match(/direct\s+growth/gi) ?? []).length > 2) score -= 6;
  return score;
}
