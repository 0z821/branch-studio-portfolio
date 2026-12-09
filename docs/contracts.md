# Shared interface
`src/domain.mjs` exports:
- parseScript(text, title?) -> Project
- validateGraph(project) -> Issue[] {id, nodeId, severity:'error'|'warning', message}
- buildPrompt(project, nodeId, template, options={pov:defaultPov(project),maxDuration:30,entryState:'',requirements:''}) -> string. Throws if missing/choice/no content or ambiguous merge entryState absent. Excludes choice/UI markers. Includes current node, explicit entry state, and up to three uniquely linked predecessor nodes for continuity reference (including their confirmed entry state). Never includes alternative branches or future spoilers.
- validateOutput(value,maxDuration=30) -> string[] errors. value parsed array, require nonempty and template required fields.
- layoutGraph(nodes,edges) -> nodes with updated position (React Flow native shape below)
- importProject(value) -> Project (validates shape, throws on malformed)
- nodeTypesLabels: map scene/choice/branch/merge/ending/missing -> Chinese label.

Project = {version:1,title,source:string,nodes:Node[],edges:Edge[], results:{[nodeId]:{fingerprint:string,groups:array}}, promptOptions:{[nodeId]:{pov,maxDuration,entryState,requirements}}}
Node = {id:string,position:{x,y},type:'story',data:{kind:'scene'|'choice'|'branch'|'merge'|'ending'|'missing',title:string,content:string,sourceStart:number,sourceEnd:number,notes:string}}
Source ranges are 1-based inclusive, 0 for manually added/missing. Node content contains original node text. Edits change content not immutable source. Missing nodes have no content. For choice nodes content is UI/decision text, not video.
Edge = {id,source,target,label:string,type:'smoothstep',data:{kind:'next'|'option'|'rewind'|'inferred',confirmed?:boolean},animated?:boolean}
Frontend handles mutations/save: localStorage key branch-studio-project-v1. Preserve data shape. On node content/option edit or edge change delete all results (conservative invalidation). Results fingerprint use buildPrompt output string, compare on render/export, template isn't persisted in project. Handle storage errors visibly.

Server: POST /api/generate JSON {baseUrl,apiKey,model,prompt}; baseUrl e.g. https://api.example.com/v1; appends /chat/completions. response {content:string} or HTTP error {error:string}. Keys only React memory. User configured model/provider required, no default provider or model claim. Timeout 120 sec. Browser can import result JSON for manual/offline flow.
Frontend can fetch /example.txt and /pov-template.md; all source assets are available. Use 3 columns, left original source with line IDs source-line-N, graph center, right node editor + tabs for prompt. Header upload, settings, export project. Show true counts, status saved/error, issue panel, node add/delete/connect; clicking edge permits rename/delete. Search filters node list (do not mutate graph). Responsive hide source behind toggle on narrower view, maintain usable graph/editor.
Node result generation button builds prompt using domain then calls server. Without settings opens model settings. Export generation request .md always available for eligible nodes. No fake generated content. Result JSON import validates, display array groups and animationPrompt. Shared merge requires explicit entryState; notes about weapon divergence shown by validator. Current entry state allows one chosen route variant per node; clearly label that only the current variant is stored.

- defaultPov(project) -> explicit global POV identity from source, otherwise 视角主角.
