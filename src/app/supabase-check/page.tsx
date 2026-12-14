import { createClient } from "@/utils/supabase/server";

export default async function SupabaseCheckPage() {
  const supabase = await createClient();
  const { data: shops, error } = await supabase
    .from("shops")
    .select("id, name")
    .limit(10);

  return (
    <main style={{ padding: 32, fontFamily: "sans-serif" }}>
      <h1>Supabase connection check</h1>

      {error ? (
        <p role="alert">Supabase returned an error: {error.message}</p>
      ) : shops?.length ? (
        <>
          <p>Connected. Shops visible to this signed-in user:</p>
          <ul>
            {shops.map((shop) => (
              <li key={shop.id}>{shop.name}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>
          Supabase responded, but this session cannot see any shops yet. Sign in
          and create a shop to check the authenticated RLS path.
        </p>
      )}
    </main>
  );
}
