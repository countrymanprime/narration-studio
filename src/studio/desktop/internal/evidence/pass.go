// This file holds the source-identity cache every pass outside the recording check shares.
package evidence

import "sync"

// OncePerPass identifies each source file once: the first ask of a path reads it through read, relative to projectFolder, and every
// later ask of that path is answered with what the first one got, an error included. It is for one pass - one binding call, one
// stage evaluation, one run - so a chapter cut into many items reads its recording once, and three analyzers asking about one item
// agree. Take a new one for the next pass: nothing is kept from one pass to the next, so each pass samples the content of every
// file it asks about, and no unchanged size or modification time stands for it. It is safe for concurrent use; two files asked at
// the same moment are read one after the other.
func OncePerPass(projectFolder string, read func(path, projectFolder string) (SourceIdentity, error)) SourceIdentifier {
	type answer struct {
		identity SourceIdentity
		err      error
	}
	var mu sync.Mutex
	seen := map[string]answer{}
	return func(path string) (SourceIdentity, error) {
		mu.Lock()
		defer mu.Unlock()
		got, ok := seen[path]
		if !ok {
			got.identity, got.err = read(path, projectFolder)
			seen[path] = got
		}
		return got.identity, got.err
	}
}
