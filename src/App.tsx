import { useState } from "react";
import AuthScreens, { type Session } from "./AuthScreens";
import PayflowPosAdmin from "./PayflowPosAdmin";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [skipLogin] = useState(true); // set to false to test login first

  if (!session && !skipLogin) return <AuthScreens onAuthenticated={setSession} />;
  return <PayflowPosAdmin />;
}