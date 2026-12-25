"use client";
import { unblock } from "@/app/room-actions";
import { ActButton } from "./act-button";

export const Unblock = ({ username }: { username: string }) => <ActButton label={`Unblock ${username}`} act={() => unblock(username)}>Unblock</ActButton>;
