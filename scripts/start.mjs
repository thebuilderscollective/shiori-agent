// Railway supplies HOSTNAME as the container hostname. Next's standalone server would
// bind to that single interface, which leaves the Railway edge proxy with a 502.
process.env.HOSTNAME = "0.0.0.0";
process.env.PORT ??= "3000";

await import("../.next/standalone/server.js");
