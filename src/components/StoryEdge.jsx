import React from 'react';
import { BaseEdge, getStraightPath } from '@xyflow/react';
export default function StoryEdge({id,source,target,data,label,style,markerEnd,sourceX,sourceY,targetX,targetY,sourcePosition,targetPosition}) {
 // The app recomputes routes on drag. React Flow fallback keeps new links usable before layout.
 const points=data.points;
 const path=points?.length?points.map((p,i)=>`${i?'L':'M'} ${p[0]} ${p[1]}`).join(' '):getStraightPath({sourceX,sourceY,targetX,targetY,sourcePosition,targetPosition})[0];
 return <>
  <BaseEdge id={id} path={path} markerEnd={markerEnd} style={style}/>
  {data.caption&&<foreignObject x={data.labelX-96} y={data.labelY-22} width={192} height={44} className="edge-label-box" requiredExtensions="http://www.w3.org/1999/xhtml">
   <div className={`edge-caption ${data.kind==='rewind'?'rewind-caption':''}`} title={String(label||'')}>{data.caption}</div>
  </foreignObject>}
 </>;
}
