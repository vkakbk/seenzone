import "server-only";
import { cookies } from "next/headers";
import { cleanServices } from "./tonight";

/** The streaming services this browser has been told about. Kept in a cookie, like the country, so it works without an account. */
export const myServices = async (): Promise<string[]> => cleanServices(((await cookies()).get("services")?.value ?? "").split("."));
