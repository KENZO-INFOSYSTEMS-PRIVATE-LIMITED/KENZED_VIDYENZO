/* Reached only when API_URL is not set; otherwise next.config.ts passes /api to the server. */
export const dynamic = 'force-dynamic';
const reply = () => Response.json({ error: 'This website is not connected to its server yet. The administrator must set API_URL in Vercel and redeploy.' }, { status: 503 });
export { reply as GET, reply as POST, reply as PUT, reply as DELETE };
