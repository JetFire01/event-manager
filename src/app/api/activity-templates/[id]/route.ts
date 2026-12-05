import { NextRequest } from "next/server";
import { deleteTemplate, updateTemplate } from "@/lib/directories";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return updateTemplate("activity", (await params).id, request);
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return deleteTemplate("activity", (await params).id);
}
