export type QueryClassification =
  | "FACTUAL_ANSWERABLE"
  | "FACTUAL_NOT_FOUND"
  | "OPINIONATED_ADVICE"
  | "PII_RISK"
  | "OUT_OF_SCOPE";

export type SourceCitation = {
  title: string;
  url: string;
};

export type RetrievedChunk = {
  chunkId: string;
  docId: string;
  title: string;
  url: string;
  text: string;
  distance: number | null;
  similarity: number | null;
  metadata: Record<string, string | number | boolean>;
};

export type RetrievalResult = {
  question: string;
  chunks: RetrievedChunk[];
  selectedSource: SourceCitation | null;
  embeddingModel: string;
  collectionName: string;
  retrievedAt: string;
};

export type AskResponse = {
  answer: string;
  citation: SourceCitation | null;
  classification: QueryClassification;
  lastUpdatedFromSources: string;
  refused: boolean;
};
