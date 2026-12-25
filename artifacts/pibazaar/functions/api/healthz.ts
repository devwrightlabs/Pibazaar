import { json } from "../_lib/db";

export async function onRequestGet(): Promise<Response> {
  return json({ status: "ok" });
}
