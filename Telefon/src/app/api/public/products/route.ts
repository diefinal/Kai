import { forbiddenApiResponse } from "@/lib/forbiddenApiResponse";

export const dynamic = "force-dynamic";

export async function GET() {
  return forbiddenApiResponse();
}

export async function POST() {
  return forbiddenApiResponse();
}
