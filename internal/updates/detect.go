package updates

import (
	"os"
	"strings"
)

const (
	InstallMethodHAApp  = "ha_app"
	InstallMethodDocker = "docker"
	InstallMethodBinary = "binary"

	haOptionsFile       = "/data/options.json"
	containerMarkerFile = "/etc/itemized-container"
	dockerEnvFile       = "/.dockerenv"
	podmanEnvFile       = "/run/.containerenv"
)

// OSFileExists reports whether path exists on the local filesystem.
func OSFileExists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

// DetectInstallMethod returns the deployment method in deterministic priority order:
// ha_app -> docker -> binary. It intentionally avoids reading SUPERVISOR_TOKEN from
// the environment so documentation drift checks stay aligned with operator config vars.
func DetectInstallMethod(authMode, haAppSlug string, fileExists func(string) bool) string {
	if fileExists == nil {
		fileExists = OSFileExists
	}
	if strings.EqualFold(strings.TrimSpace(authMode), "home_assistant") ||
		strings.TrimSpace(haAppSlug) != "" ||
		fileExists(haOptionsFile) {
		return InstallMethodHAApp
	}
	if fileExists(containerMarkerFile) ||
		fileExists(dockerEnvFile) ||
		fileExists(podmanEnvFile) {
		return InstallMethodDocker
	}
	return InstallMethodBinary
}
