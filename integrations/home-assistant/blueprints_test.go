package homeassistant

import (
	"os"
	"regexp"
	"strings"
	"testing"

	"go.yaml.in/yaml/v3"
)

const (
	packagePath           = "packages/itemized_rest_commands.yaml"
	expirationBlueprint   = "blueprints/automation/itemized/expiration_actions.yaml"
	shoppingBlueprint     = "blueprints/automation/itemized/shopping_reminder.yaml"
	itemizedSecret        = "itemized_auth_header"
	restCommandReference  = `\brest_command\.([A-Za-z0-9_]+)`
	expirationBlueprintID = "expiration_actions"
)

var knownRestCommands = map[string]bool{
	"itemized_get":   true,
	"itemized_post":  true,
	"itemized_patch": true,
}

func parseYAML(t *testing.T, path string) *yaml.Node {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	var doc yaml.Node
	if err := yaml.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	if len(doc.Content) == 0 {
		t.Fatalf("%s is empty", path)
	}
	return doc.Content[0]
}

func mappingValue(node *yaml.Node, key string) *yaml.Node {
	if node == nil || node.Kind != yaml.MappingNode {
		return nil
	}
	for i := 0; i+1 < len(node.Content); i += 2 {
		if node.Content[i].Value == key {
			return node.Content[i+1]
		}
	}
	return nil
}

func walk(node *yaml.Node, fn func(*yaml.Node)) {
	if node == nil {
		return
	}
	fn(node)
	for _, child := range node.Content {
		walk(child, fn)
	}
}

func scalarValues(node *yaml.Node) []string {
	var values []string
	walk(node, func(n *yaml.Node) {
		if n.Kind == yaml.ScalarNode {
			values = append(values, n.Value)
		}
	})
	return values
}

func TestRestCommandPackage(t *testing.T) {
	root := parseYAML(t, packagePath)
	rest := mappingValue(root, "rest_command")
	if rest == nil || rest.Kind != yaml.MappingNode {
		t.Fatalf("%s: missing rest_command mapping", packagePath)
	}

	tests := []struct {
		name    string
		method  string
		payload bool
	}{
		{name: "itemized_get", method: "GET"},
		{name: "itemized_post", method: "POST", payload: true},
		{name: "itemized_patch", method: "PATCH", payload: true},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			cmd := mappingValue(rest, tc.name)
			if cmd == nil || cmd.Kind != yaml.MappingNode {
				t.Fatalf("%s: missing rest_command.%s", packagePath, tc.name)
			}

			url := mappingValue(cmd, "url")
			if url == nil || url.Kind != yaml.ScalarNode {
				t.Fatalf("%s: %s missing url", packagePath, tc.name)
			}
			if !strings.Contains(url.Value, "{{ base_url }}") || !strings.Contains(url.Value, "{{ path }}") {
				t.Errorf("%s: url %q is not composed from base_url and path", tc.name, url.Value)
			}

			headers := mappingValue(cmd, "headers")
			auth := mappingValue(headers, "Authorization")
			if auth == nil {
				t.Fatalf("%s: %s missing Authorization header", packagePath, tc.name)
			}
			if auth.Tag != "!secret" {
				t.Errorf("%s: Authorization tag = %q, want !secret", tc.name, auth.Tag)
			}
			if auth.Value != itemizedSecret {
				t.Errorf("%s: Authorization secret = %q, want %q", tc.name, auth.Value, itemizedSecret)
			}

			accept := mappingValue(headers, "Accept")
			if accept == nil || !strings.Contains(strings.ToLower(accept.Value), "application/json") {
				t.Errorf("%s: missing JSON Accept header", tc.name)
			}

			method := mappingValue(cmd, "method")
			if method == nil || !strings.EqualFold(method.Value, tc.method) {
				t.Errorf("%s: method = %v, want %s", tc.name, method, tc.method)
			}

			if timeout := mappingValue(cmd, "timeout"); timeout == nil {
				t.Errorf("%s: missing timeout", tc.name)
			}

			payload := mappingValue(cmd, "payload")
			if tc.payload {
				if payload == nil || !strings.Contains(payload.Value, "{{ payload") {
					t.Errorf("%s: missing templated payload", tc.name)
				}
				contentType := mappingValue(cmd, "content_type")
				if contentType == nil || !strings.Contains(strings.ToLower(contentType.Value), "application/json") {
					t.Errorf("%s: missing JSON content_type", tc.name)
				}
			} else if payload != nil {
				t.Errorf("%s: GET command should not set a payload", tc.name)
			}
		})
	}

	for _, value := range scalarValues(root) {
		if strings.Contains(value, "itm_") {
			t.Errorf("%s: contains a literal itm_ token", packagePath)
		}
		if strings.Contains(value, "http://") || strings.Contains(value, "https://") {
			t.Errorf("%s: contains a literal host URL %q", packagePath, value)
		}
	}
}

func TestBlueprintStructure(t *testing.T) {
	tests := []struct {
		name           string
		path           string
		wantInputs     []string
		wantContains   []string
		checkZoneEntry bool
	}{
		{
			name:       expirationBlueprintID,
			path:       expirationBlueprint,
			wantInputs: []string{"notify_action", "notify_time", "snooze_days", "max_notifications", "base_url"},
			wantContains: []string{
				"mobile_app_notification_action",
				"ITEMIZED_CONSUME_",
				"ITEMIZED_SNOOZE_",
				"clear_notification",
				"due_before",
				"groupby('location_name')",
				"itemized_kind",
			},
		},
		{
			name:           "shopping_reminder",
			path:           shoppingBlueprint,
			wantInputs:     []string{"person", "zone", "notify_action", "max_items", "base_url"},
			wantContains:   []string{"join('; ')", "and"},
			checkZoneEntry: true,
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			root := parseYAML(t, tc.path)
			blueprint := mappingValue(root, "blueprint")
			if blueprint == nil {
				t.Fatalf("%s: missing blueprint mapping", tc.path)
			}

			domain := mappingValue(blueprint, "domain")
			if domain == nil || domain.Value != "automation" {
				t.Errorf("%s: blueprint.domain = %v, want automation", tc.path, domain)
			}
			name := mappingValue(blueprint, "name")
			if name == nil || strings.TrimSpace(name.Value) == "" {
				t.Errorf("%s: blueprint.name is missing", tc.path)
			}
			inputs := mappingValue(blueprint, "input")
			if inputs == nil || inputs.Kind != yaml.MappingNode {
				t.Fatalf("%s: missing blueprint.input mapping", tc.path)
			}

			declared := map[string]bool{}
			for i := 0; i+1 < len(inputs.Content); i += 2 {
				declared[inputs.Content[i].Value] = true
			}
			for _, want := range tc.wantInputs {
				if !declared[want] {
					t.Errorf("%s: missing declared input %q", tc.path, want)
				}
			}

			walk(root, func(n *yaml.Node) {
				if n.Tag == "!input" && !declared[n.Value] {
					t.Errorf("%s: !input %q is not declared in blueprint.input", tc.path, n.Value)
				}
			})

			re := regexp.MustCompile(restCommandReference)
			for _, value := range scalarValues(root) {
				for _, match := range re.FindAllStringSubmatch(value, -1) {
					if !knownRestCommands[match[1]] {
						t.Errorf("%s: references unknown rest_command.%s", tc.path, match[1])
					}
				}
				if strings.Contains(value, "itm_") {
					t.Errorf("%s: contains a literal itm_ token", tc.path)
				}
			}

			joined := strings.Join(scalarValues(root), "\n")
			for _, want := range tc.wantContains {
				if !strings.Contains(joined, want) {
					t.Errorf("%s: missing %q", tc.path, want)
				}
			}

			if tc.checkZoneEntry {
				triggers := mappingValue(root, "trigger")
				if triggers == nil || triggers.Kind != yaml.SequenceNode || len(triggers.Content) == 0 {
					t.Fatalf("%s: missing trigger list", tc.path)
				}
				triggerType := mappingValue(triggers.Content[0], "trigger")
				if triggerType == nil || triggerType.Value != "zone" {
					t.Errorf("%s: first trigger type = %v, want zone", tc.path, triggerType)
				}
				event := mappingValue(triggers.Content[0], "event")
				if event == nil || event.Value != "enter" {
					t.Errorf("%s: zone event = %v, want enter", tc.path, event)
				}
			}
		})
	}
}
