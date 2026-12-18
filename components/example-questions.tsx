import { ArrowIcon } from "./icons";

const EXAMPLES = [
  "What is the expense ratio of HDFC Mid Cap Fund Direct Growth?",
  "What is the exit load for HDFC Large Cap Fund Direct Growth?",
  "What is the minimum SIP for HDFC Flexi Cap Direct Plan Growth?",
];

export function ExampleQuestions({ onSelect }: { onSelect: (question: string) => void }) {
  return (
    <section className="examples-section" aria-labelledby="examples-heading">
      <h2 id="examples-heading" className="section-label">Try an example</h2>
      <div className="example-grid">
        {EXAMPLES.map((question) => (
          <button key={question} type="button" className="example-card" onClick={() => onSelect(question)}>
            <span className="example-question">{question}</span>
            <span className="example-action">
              Ask this <ArrowIcon />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
