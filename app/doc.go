// Package app is the public embedding facade for Itemized.
//
// It lets an external Go program run one or more isolated Itemized instances in
// a single process: each instance owns its own SQLite database, configuration,
// outbound HTTP clients, operator policy controls, and notification scheduling.
// Internal packages stay private; this package exposes only the stable surface
// embedders need.
//
// Typical usage:
//
//	conn, err := app.OpenDB("/data/household.db")
//	if err != nil {
//		return err
//	}
//	defer app.CheckpointAndClose(conn)
//
//	instance, err := app.New(app.Config{
//		DB:                 conn,
//		BaseURL:            "https://household.example.com",
//		DisableEnvFallback: true,
//		Timezone:           mustLoad("America/New_York"),
//	})
//	if err != nil {
//		return err
//	}
//	http.ListenAndServe(":8080", instance.Handler())
//
// Call RunNotifications on your own schedule (or not at all) instead of relying
// on Itemized's background goroutine.
package app
