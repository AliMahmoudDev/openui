"use client";

import "@openuidev/react-ui/components.css";
import "@openuidev/thesys/styles.css";

import dynamic from "next/dynamic";

const CloudChat = dynamic(
  () => import("@/components/cloud-chat").then((module) => module.CloudChat),
  { ssr: false },
);

export default function Page() {
  return <CloudChat />;
}
