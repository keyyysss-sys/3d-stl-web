"use client";

import { signOut } from "@/app/actions/auth";
import { Form, FormMessage, Submit } from "./form";

/** On a shared computer it matters that nobody walks away from a sign-out that never arrived. */
export const SignOut = () => <Form action={signOut} quiet><Submit look="quiet" busy="Signing out">Sign out</Submit><FormMessage /></Form>;
