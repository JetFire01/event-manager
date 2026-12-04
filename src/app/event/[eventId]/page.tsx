import { redirect } from "next/navigation";

// Тусовка без раздела в адресе открывается на «Обзоре».
export default async function EventIndexPage({ params }: { params: Promise<{ eventId: string }> }) {
  const { eventId } = await params;
  redirect(`/event/${eventId}/overview`);
}
