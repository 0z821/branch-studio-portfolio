import React from "react";

export default function StoryLines({
  text,
  characters = [],
  loveInterests,
  className = "",
}) {
  const leads =
    loveInterests ??
    characters.filter((c) => c.role === "love_interest").map((c) => c.name);
  return text.split("\n").map((line, i) => {
    const speech = /^([^：:“”]+)[：:]\s*(“.*)/.exec(line);
    if (!speech)
      return (
        <p
          className={`o-line ${line.startsWith("△ ") ? "action" : "thought"} ${className}`}
          key={i}
        >
          {line}
        </p>
      );
    const name = speech[1],
      index = leads.indexOf(name);
    const color =
      name === "我"
        ? "me"
        : index >= 0 && characters.some((c) => c.name === name)
          ? (index % 4) + 1
          : undefined;
    return (
      <p className={`o-line ${className}`} key={i}>
        <span className="who" data-c={color}>
          {name}：
        </span>
        {speech[2]}
      </p>
    );
  });
}
