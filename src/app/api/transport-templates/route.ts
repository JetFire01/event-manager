import { NextRequest } from "next/server";
import { createTemplate, listTemplates } from "@/lib/directories";

export async function GET() {
  return listTemplates("transport");
}

export async function POST(request: NextRequest) {
  return createTemplate("transport", request);
}
