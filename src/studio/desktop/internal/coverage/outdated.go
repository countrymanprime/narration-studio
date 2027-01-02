package coverage

// Outdated is the report the check recordID stored, when an earlier version of the check made it: what the narrator
// answered about its gaps is moved to the gaps of the check made now (gapreview). It reads nothing for a current one.
func (s *Service) Outdated(recordID string) (Report, bool) {
	record, ok := s.ledger.Get(recordID)
	if !ok || record.AnalyzerVersion == AnalyzerVersion {
		return Report{}, false
	}
	stored, ok := s.results.read(recordID)
	return stored.Report, ok
}
