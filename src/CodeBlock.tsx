import { PrismLight } from 'react-syntax-highlighter'
import bash from 'react-syntax-highlighter/dist/esm/languages/prism/bash'
import javascript from 'react-syntax-highlighter/dist/esm/languages/prism/javascript'
import typescript from 'react-syntax-highlighter/dist/esm/languages/prism/typescript'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import rust from 'react-syntax-highlighter/dist/esm/languages/prism/rust'
import vscDarkPlus from 'react-syntax-highlighter/dist/esm/styles/prism/vsc-dark-plus'

for (const [name, syntax] of Object.entries({ bash, javascript, typescript, json, rust })) PrismLight.registerLanguage(name, syntax)

const aliases: Record<string, string> = { js: 'javascript', ts: 'typescript', sh: 'bash', rs: 'rust' }

export default function CodeBlock({ language, text }: { language: string; text: string }) {
  return <PrismLight PreTag="div" language={aliases[language] || language} style={vscDarkPlus}>{text}</PrismLight>
}
