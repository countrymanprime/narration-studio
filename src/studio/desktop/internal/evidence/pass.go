// This file holds the once-a-pass source-identity answer.
package evidence

import "sync"

// OncePerPass identifies each source file once: the first ask of a path reads it through read, relative to projectFolder, and every
// later ask of that path is answered with what the first one got, an error included. It is for one pass - one binding call, one
// stage evaluation, one run - so a chapter cut into many items reads its recording once, and three analyzers asking about one item
// agree. Take a new one for the next pass: nothing is kept from one pass to the next. What a pass's first ask proves is read's to
// say: Identify samples the file's content, and an IdentityCache's methods keep their own rule. It is safe for concurrent use, and
// different files are read at the same time.
func OncePerPass(projectFolder string, read func(path, projectFolder string) (SourceIdentity, error)) SourceIdentifier {
	var mu sync.Mutex
	seen := map[string]func() (SourceIdentity, error){}
	return func(path string) (SourceIdentity, error) {
		mu.Lock()
		once, ok := seen[path]
		if !ok {
			once = sync.OnceValues(func() (SourceIdentity, error) { return read(path, projectFolder) })
			seen[path] = once
		}
		mu.Unlock()
		return once()
	}
}
