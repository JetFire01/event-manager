import { NextRequest } from "next/server";
import { deleteTemplate, updateTemplate } from "@/lib/directories";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return updateTemplate("transport", (await params).id, request);
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return deleteTemplate("transport", (await params).id);
}
