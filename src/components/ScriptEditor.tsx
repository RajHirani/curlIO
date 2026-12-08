import { CodeEditor } from "./CodeEditor";

const KINDS = {
  pre: {
    title: "Runs before the request is sent",
    example: 'curlIO.environment.set("timestamp", Date.now());',
  },
  test: {
    title: "Runs after the response arrives",
    example: 'const body = curlIO.response.json();\ncurlIO.environment.set("token", body.token);\n\ncurlIO.test("status is 200", () => {\n  curlIO.expect(curlIO.response.code).to.equal(200);\n});',
  },
};

interface Props {
  kind: keyof typeof KINDS;
  value: string;
  onChange: (value: string) => void;
}

export function ScriptEditor({ kind, value, onChange }: Props) {
  return (
    <>
      <div className="section-title">{KINDS[kind].title}</div>
      <CodeEditor value={value} lang="javascript" placeholder={KINDS[kind].example} onChange={onChange} />
    </>
  );
}
