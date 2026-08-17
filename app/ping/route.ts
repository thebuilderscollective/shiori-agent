export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { message: "pong" },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
